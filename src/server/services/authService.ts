import crypto from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { getMysqlPool, isMysqlAuthConfigured } from '../db/mysqlAuthStore';
import { HttpApiError } from '../security/middleware';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../security/authCrypto';
import type { Role } from '../../lib/rbac/types';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const registerInputSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(3, 'Ad və soyad ən azı 3 simvol olmalıdır.')
    .max(120, 'Ad və soyad çox uzundur.'),
  companyName: z
    .string()
    .trim()
    .min(2, 'Şirkət adı ən azı 2 simvol olmalıdır.')
    .max(140, 'Şirkət adı çox uzundur.'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Düzgün e-poçt ünvanı daxil edin.')
    .max(191),
  password: z
    .string()
    .min(8, 'Şifrə ən azı 8 simvol olmalıdır.')
    .max(128, 'Şifrə çox uzundur.'),
});

export const loginInputSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Düzgün e-poçt ünvanı daxil edin.')
    .max(191),
  password: z.string().min(1, 'Şifrə daxil edin.').max(128),
});

export interface PublicAuthUserDto {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  title: string;
  organizationId: string;
  organizationName: string;
  websiteId: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AuthStatusDto {
  needsSetup: boolean;
  hasUsers: boolean;
  databaseDriver: 'mysql' | 'sqlite';
  mysqlConfigured: boolean;
}

export interface AuthResultDto {
  token: string;
  expiresAt: string;
  user: PublicAuthUserDto;
  databaseDriver: 'mysql' | 'sqlite';
}

const VALID_ROLES = new Set<Role>([
  'SuperAdmin',
  'Admin',
  'Manager',
  'Employee',
  'User',
]);

function normalizeRole(value: string): Role {
  return VALID_ROLES.has(value as Role) ? (value as Role) : 'User';
}

function slugifySafe(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || 'org';
}

interface InternalUserRow {
  id: string;
  fullName: string;
  email: string;
  passwordHash: string;
  role: string;
  title: string;
  organizationId: string;
  organizationName: string;
  websiteId: string;
  isActive: boolean | number;
  lastLoginAt: Date | string | null;
  createdAt: Date | string;
}

function toPublicUser(row: InternalUserRow): PublicAuthUserDto {
  const lastLogin =
    row.lastLoginAt instanceof Date
      ? row.lastLoginAt.toISOString()
      : typeof row.lastLoginAt === 'string'
        ? new Date(row.lastLoginAt).toISOString()
        : null;
  const created =
    row.createdAt instanceof Date
      ? row.createdAt.toISOString()
      : new Date(row.createdAt).toISOString();

  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    role: normalizeRole(row.role),
    title: row.title,
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    websiteId: row.websiteId,
    lastLoginAt: lastLogin,
    createdAt: created,
  };
}

function getActiveDriver(): 'mysql' | 'sqlite' {
  return isMysqlAuthConfigured() ? 'mysql' : 'sqlite';
}

async function logAuthAudit(
  organizationId: string,
  websiteId: string,
  actorName: string,
  actorRole: string,
  action: string,
  result: 'SUCCESS' | 'FAILED',
  details: string
): Promise<void> {
  try {
    await prisma.packageAuditLog.create({
      data: {
        tenantId: organizationId || 'platform',
        websiteId: websiteId || 'platform',
        actorName: actorName.slice(0, 120),
        actorRole: actorRole.slice(0, 40),
        action,
        packageHash: '',
        sectionsJson: '["auth"]',
        result,
        details: details.slice(0, 400),
      },
    });
  } catch {
    // Non-fatal
  }
}

export async function getAuthStatus(): Promise<AuthStatusDto> {
  const driver = getActiveDriver();

  if (driver === 'mysql') {
    const pool = await getMysqlPool();
    const [rows] = await pool.execute<Array<RowDataPacket & { cnt: number }>>(
      'SELECT COUNT(*) AS cnt FROM `UserAccount`'
    );
    const count = Number(rows[0]?.cnt ?? 0);
    return {
      needsSetup: count === 0,
      hasUsers: count > 0,
      databaseDriver: 'mysql',
      mysqlConfigured: true,
    };
  }

  await bootstrapDatabase();
  const count = await prisma.userAccount.count();
  return {
    needsSetup: count === 0,
    hasUsers: count > 0,
    databaseDriver: 'sqlite',
    mysqlConfigured: false,
  };
}

export async function bootstrapInitialAdmin(rawInput: unknown): Promise<AuthResultDto> {
  const input = registerInputSchema.parse(rawInput);
  const driver = getActiveDriver();
  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const userId = `usr_${crypto.randomBytes(10).toString('hex')}`;
  const sessionId = `ses_${crypto.randomBytes(10).toString('hex')}`;
  const orgSlug = slugifySafe(input.companyName);
  const suffix = crypto.randomBytes(3).toString('hex');
  const organizationId = `org-${orgSlug}-${suffix}`;
  const websiteId = `site-${orgSlug}-${suffix}`;
  const role: Role = 'SuperAdmin';
  const title = 'Baş İnzibatçı';

  if (driver === 'mysql') {
    const pool = await getMysqlPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [cntRows] = await conn.execute<Array<RowDataPacket & { cnt: number }>>(
        'SELECT COUNT(*) AS cnt FROM `UserAccount` FOR UPDATE'
      );
      if (Number(cntRows[0]?.cnt ?? 0) > 0) {
        await conn.rollback();
        throw new HttpApiError(
          403,
          'SETUP_ALREADY_COMPLETED',
          'Açıq qeydiyyat deaktiv edilib. Sistem artıq quraşdırılıb.'
        );
      }

      await conn.execute(
        `INSERT INTO \`UserAccount\`
         (\`id\`, \`fullName\`, \`email\`, \`passwordHash\`, \`role\`, \`title\`, \`organizationId\`, \`organizationName\`, \`websiteId\`, \`isActive\`, \`lastLoginAt\`, \`createdAt\`, \`updatedAt\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [
          userId,
          input.fullName,
          input.email,
          passwordHash,
          role,
          title,
          organizationId,
          input.companyName,
          websiteId,
          now,
          now,
          now,
        ]
      );

      await conn.execute(
        `INSERT INTO \`AuthSession\` (\`id\`, \`tokenHash\`, \`userId\`, \`expiresAt\`, \`createdAt\`)
         VALUES (?, ?, ?, ?, ?)`,
        [sessionId, tokenHash, userId, expiresAt, now]
      );

      await conn.commit();

      return {
        token: rawToken,
        expiresAt: expiresAt.toISOString(),
        user: toPublicUser({
          id: userId,
          fullName: input.fullName,
          email: input.email,
          passwordHash: '',
          role,
          title,
          organizationId,
          organizationName: input.companyName,
          websiteId,
          isActive: 1,
          lastLoginAt: now,
          createdAt: now,
        }),
        databaseDriver: 'mysql',
      };
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  }

  await bootstrapDatabase();

  const created = await prisma.$transaction(async (tx) => {
    const userCount = await tx.userAccount.count();
    if (userCount > 0) {
      throw new HttpApiError(
        403,
        'SETUP_ALREADY_COMPLETED',
        'Açıq qeydiyyat deaktiv edilib. Sistem artıq quraşdırılıb.'
      );
    }

    const user = await tx.userAccount.create({
      data: {
        id: userId,
        fullName: input.fullName,
        email: input.email,
        passwordHash,
        role,
        title,
        organizationId,
        organizationName: input.companyName,
        websiteId,
        isActive: true,
        lastLoginAt: now,
      },
    });

    await tx.authSession.create({
      data: {
        id: sessionId,
        tokenHash,
        userId: user.id,
        expiresAt,
      },
    });

    return user;
  });

  await logAuthAudit(
    created.organizationId,
    created.websiteId,
    created.fullName,
    created.role,
    'AUTH_BOOTSTRAP',
    'SUCCESS',
    `İlk SuperAdmin hesabı yaradıldı (${created.email})`
  );

  return {
    token: rawToken,
    expiresAt: expiresAt.toISOString(),
    user: toPublicUser(created),
    databaseDriver: 'sqlite',
  };
}

export interface TwoFactorChallengeResultDto {
  requiresTwoFactor: true;
  challengeToken: string;
  userEmail: string;
}

export async function loginUserAccount(
  rawInput: unknown
): Promise<AuthResultDto | TwoFactorChallengeResultDto> {
  const input = loginInputSchema.parse(rawInput);
  const driver = getActiveDriver();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const sessionId = `ses_${crypto.randomBytes(10).toString('hex')}`;

  if (driver === 'mysql') {
    const pool = await getMysqlPool();
    const [rows] = await pool.execute<Array<RowDataPacket & InternalUserRow>>(
      'SELECT * FROM `UserAccount` WHERE `email` = ? LIMIT 1',
      [input.email]
    );
    const userRow = rows[0];
    if (!userRow || !userRow.isActive) {
      throw new HttpApiError(
        401,
        'INVALID_CREDENTIALS',
        'E-poçt ünvanı və ya şifrə yanlışdır.'
      );
    }

    const ok = await verifyPassword(input.password, userRow.passwordHash);
    if (!ok) {
      throw new HttpApiError(
        401,
        'INVALID_CREDENTIALS',
        'E-poçt ünvanı və ya şifrə yanlışdır.'
      );
    }

    await pool.execute(
      'UPDATE `UserAccount` SET `lastLoginAt` = ?, `updatedAt` = ? WHERE `id` = ?',
      [now, now, userRow.id]
    );
    await pool.execute(
      'INSERT INTO `AuthSession` (`id`, `tokenHash`, `userId`, `expiresAt`, `createdAt`) VALUES (?, ?, ?, ?, ?)',
      [sessionId, tokenHash, userRow.id, expiresAt, now]
    );

    return {
      token: rawToken,
      expiresAt: expiresAt.toISOString(),
      user: toPublicUser({ ...userRow, lastLoginAt: now }),
      databaseDriver: 'mysql',
    };
  }

  await bootstrapDatabase();

  const user = await prisma.userAccount.findUnique({
    where: { email: input.email },
    include: { twoFactor: true },
  });
  if (!user || !user.isActive) {
    throw new HttpApiError(
      401,
      'INVALID_CREDENTIALS',
      'E-poçt ünvanı və ya şifrə yanlışdır.'
    );
  }

  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) {
    await logAuthAudit(
      user.organizationId,
      user.websiteId,
      user.fullName,
      user.role,
      'AUTH_LOGIN_FAILED',
      'FAILED',
      `Uğursuz giriş cəhdi (${user.email})`
    );
    throw new HttpApiError(
      401,
      'INVALID_CREDENTIALS',
      'E-poçt ünvanı və ya şifrə yanlışdır.'
    );
  }

  // Optional 2FA: if enabled for this account, issue short-lived challenge token first
  if (user.twoFactor?.enabled) {
    const { createTwoFactorChallengeToken } = await import('../security/totp');
    return {
      requiresTwoFactor: true,
      challengeToken: createTwoFactorChallengeToken(user.id),
      userEmail: user.email,
    };
  }

  const updatedUser = await prisma.$transaction(async (tx) => {
    const u = await tx.userAccount.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
    });
    await tx.authSession.create({
      data: {
        id: sessionId,
        tokenHash,
        userId: user.id,
        tenantId: user.tenantId ?? null,
        twoFactorVerified: false,
        expiresAt,
      },
    });
    return u;
  });

  await logAuthAudit(
    updatedUser.organizationId,
    updatedUser.websiteId,
    updatedUser.fullName,
    updatedUser.role,
    'AUTH_LOGIN',
    'SUCCESS',
    `İstifadəçi daxil oldu (${updatedUser.email})`
  );

  return {
    token: rawToken,
    expiresAt: expiresAt.toISOString(),
    user: toPublicUser(updatedUser),
    databaseDriver: 'sqlite',
  };
}

export async function completeTwoFactorLogin(input: {
  challengeToken: string;
  code: string;
}): Promise<AuthResultDto> {
  await bootstrapDatabase();
  const { verifyTwoFactorChallengeToken } = await import('../security/totp');
  const { verifyUserTwoFactorCode } = await import('./twoFactorService');

  const payload = verifyTwoFactorChallengeToken(input.challengeToken);
  if (!payload) {
    throw new HttpApiError(
      401,
      'CHALLENGE_EXPIRED',
      '2FA təsdiq sessiyasının vaxtı bitib. Yenidən daxil olun.'
    );
  }

  const user = await prisma.userAccount.findUnique({
    where: { id: payload.userId },
  });
  if (!user || !user.isActive) {
    throw new HttpApiError(401, 'INVALID_CREDENTIALS', 'Hesab tapılmadı və ya deaktivdir.');
  }

  const check = await verifyUserTwoFactorCode(user.id, input.code);
  if (!check.ok) {
    throw new HttpApiError(
      401,
      'INVALID_TWO_FACTOR_CODE',
      'Təsdiq kodu və ya bərpa kodu yanlışdır.'
    );
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const sessionId = `ses_${crypto.randomBytes(10).toString('hex')}`;

  const updatedUser = await prisma.$transaction(async (tx) => {
    const u = await tx.userAccount.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
    });
    await tx.authSession.create({
      data: {
        id: sessionId,
        tokenHash,
        userId: user.id,
        tenantId: user.tenantId ?? null,
        twoFactorVerified: true,
        expiresAt,
      },
    });
    return u;
  });

  await logAuthAudit(
    updatedUser.organizationId,
    updatedUser.websiteId,
    updatedUser.fullName,
    updatedUser.role,
    'AUTH_LOGIN_2FA',
    'SUCCESS',
    `2FA ilə giriş tamamlandı (${check.method || 'totp'})`
  );

  return {
    token: rawToken,
    expiresAt: expiresAt.toISOString(),
    user: toPublicUser(updatedUser),
    databaseDriver: 'sqlite',
  };
}

export async function getSessionUser(rawToken: string | null): Promise<{
  user: PublicAuthUserDto;
  databaseDriver: 'mysql' | 'sqlite';
} | null> {
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);
  const driver = getActiveDriver();
  const now = new Date();

  if (driver === 'mysql') {
    const pool = await getMysqlPool();
    const [rows] = await pool.execute<
      Array<RowDataPacket & InternalUserRow & { expiresAt: Date; revokedAt: Date | null }>
    >(
      `SELECT u.*, s.\`expiresAt\`, s.\`revokedAt\`
       FROM \`AuthSession\` s
       INNER JOIN \`UserAccount\` u ON u.\`id\` = s.\`userId\`
       WHERE s.\`tokenHash\` = ?
       LIMIT 1`,
      [tokenHash]
    );
    const row = rows[0];
    if (!row || !row.isActive || row.revokedAt || new Date(row.expiresAt) <= now) {
      return null;
    }
    return {
      user: toPublicUser(row),
      databaseDriver: 'mysql',
    };
  }

  await bootstrapDatabase();

  const session = await prisma.authSession.findUnique({
    where: { tokenHash },
    include: { user: true },
  });
  if (
    !session ||
    session.revokedAt ||
    session.expiresAt <= now ||
    !session.user ||
    !session.user.isActive
  ) {
    return null;
  }

  return {
    user: toPublicUser(session.user),
    databaseDriver: 'sqlite',
  };
}

export async function revokeSessionToken(rawToken: string | null): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  const driver = getActiveDriver();
  const now = new Date();

  if (driver === 'mysql') {
    const pool = await getMysqlPool();
    await pool.execute(
      'UPDATE `AuthSession` SET `revokedAt` = ? WHERE `tokenHash` = ? AND `revokedAt` IS NULL',
      [now, tokenHash]
    );
    return;
  }

  await bootstrapDatabase();
  const existing = await prisma.authSession.findUnique({
    where: { tokenHash },
    include: { user: true },
  });
  if (!existing) return;

  await prisma.authSession.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: now },
  });

  if (existing.user) {
    await logAuthAudit(
      existing.user.organizationId,
      existing.user.websiteId,
      existing.user.fullName,
      existing.user.role,
      'AUTH_LOGOUT',
      'SUCCESS',
      `İstifadəçi çıxış etdi (${existing.user.email})`
    );
  }
}
