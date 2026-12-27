import mysql from 'mysql2/promise';
import { isBlockedMetadataHost } from '../../modules/platform-settings/services/settingsValidation';

export interface MysqlAuthEnvConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
}

let cachedPool: mysql.Pool | null = null;
let cachedSignature = '';
let schemaInitialized = false;

export function readMysqlEnvConfig(): MysqlAuthEnvConfig | null {
  const host = process.env.MYSQL_HOST?.trim() || '';
  const database = process.env.MYSQL_DATABASE?.trim() || '';
  const user = process.env.MYSQL_USER?.trim() || '';
  const password = process.env.MYSQL_PASSWORD ?? '';
  if (!host || !database || !user || !password) {
    return null;
  }
  if (isBlockedMetadataHost(host)) {
    throw new Error('MYSQL_HOST təhlükəsizlik siyasəti ilə bloklanıb.');
  }
  const parsedPort = Number(process.env.MYSQL_PORT || '3306');
  const port =
    Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
      ? parsedPort
      : 3306;
  const sslRaw = (process.env.MYSQL_SSL || '').trim().toLowerCase();
  const ssl = sslRaw === 'true' || sslRaw === '1' || sslRaw === 'yes';

  return { host, port, database, user, password, ssl };
}

export function isMysqlAuthConfigured(): boolean {
  try {
    return readMysqlEnvConfig() !== null;
  } catch {
    return false;
  }
}

export async function getMysqlPool(): Promise<mysql.Pool> {
  const cfg = readMysqlEnvConfig();
  if (!cfg) {
    throw new Error('MYSQL_NOT_CONFIGURED');
  }

  const signature = `${cfg.host}:${cfg.port}/${cfg.database}@${cfg.user}:${cfg.ssl}`;
  if (!cachedPool || cachedSignature !== signature) {
    if (cachedPool) {
      await cachedPool.end().catch(() => {});
    }
    cachedPool = mysql.createPool({
      host: cfg.host,
      port: cfg.port,
      database: cfg.database,
      user: cfg.user,
      password: cfg.password,
      ssl: cfg.ssl ? { rejectUnauthorized: true } : undefined,
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0,
      connectTimeout: 5000,
    });
    cachedSignature = signature;
    schemaInitialized = false;
  }

  if (!schemaInitialized) {
    await ensureMysqlAuthSchema(cachedPool);
    schemaInitialized = true;
  }

  return cachedPool;
}

async function ensureMysqlAuthSchema(pool: mysql.Pool): Promise<void> {
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS \`UserAccount\` (
      \`id\` VARCHAR(64) NOT NULL,
      \`fullName\` VARCHAR(160) NOT NULL,
      \`email\` VARCHAR(191) NOT NULL,
      \`passwordHash\` VARCHAR(255) NOT NULL,
      \`role\` VARCHAR(32) NOT NULL DEFAULT 'Admin',
      \`title\` VARCHAR(120) NOT NULL DEFAULT 'Administrator',
      \`organizationId\` VARCHAR(120) NOT NULL DEFAULT 'org-default',
      \`organizationName\` VARCHAR(160) NOT NULL DEFAULT 'Web Onlive',
      \`websiteId\` VARCHAR(120) NOT NULL DEFAULT 'site-default',
      \`isActive\` TINYINT(1) NOT NULL DEFAULT 1,
      \`lastLoginAt\` DATETIME(3) NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`UserAccount_email_key\` (\`email\`),
      KEY \`UserAccount_role_idx\` (\`role\`),
      KEY \`UserAccount_organizationId_idx\` (\`organizationId\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS \`AuthSession\` (
      \`id\` VARCHAR(64) NOT NULL,
      \`tokenHash\` VARCHAR(128) NOT NULL,
      \`userId\` VARCHAR(64) NOT NULL,
      \`expiresAt\` DATETIME(3) NOT NULL,
      \`revokedAt\` DATETIME(3) NULL,
      \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`AuthSession_tokenHash_key\` (\`tokenHash\`),
      KEY \`AuthSession_userId_idx\` (\`userId\`),
      KEY \`AuthSession_expiresAt_idx\` (\`expiresAt\`),
      CONSTRAINT \`AuthSession_userId_fkey\` FOREIGN KEY (\`userId\`) REFERENCES \`UserAccount\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}
