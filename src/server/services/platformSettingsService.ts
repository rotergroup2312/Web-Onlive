import net from 'node:net';
import path from 'node:path';
import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { HttpApiError, type TenantRequestContext } from '../security/middleware';
import {
  buildSecretHint,
  decryptSecret,
  encryptSecret,
  isPersistentVaultKeyConfigured,
} from '../security/secretsVault';
import {
  AI_PROVIDER_KEYS,
  AI_PROVIDER_METADATA,
  ALL_PROVIDER_KEYS,
  DEFAULT_SMTP_CONFIG,
  DEFAULT_SQL_CONFIG,
  getDefaultAiConfig,
  getGroupForProvider,
  isAiProviderKey,
  isBlockedMetadataHost,
  isValidProviderKey,
  mutationEnvelopeSchema,
  parseProviderConfig,
  validateEndpointUrl,
} from '../../modules/platform-settings/services/settingsValidation';
import type {
  AiProviderConfig,
  AiProviderKey,
  PlatformProviderKey,
  PlatformSettingRecordDto,
  PlatformSettingsOverviewDto,
  PlatformSettingTestResultDto,
  ProviderConfigMap,
  SmtpConfig,
  SqlConfig,
  TestStatus,
} from '../../modules/platform-settings/types';

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      return { ...fallback, ...(parsed as Partial<T>) };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function getDefaultConfigForProvider<K extends PlatformProviderKey>(
  providerKey: K
): ProviderConfigMap[K] {
  if (providerKey === 'sql') return DEFAULT_SQL_CONFIG as ProviderConfigMap[K];
  if (providerKey === 'smtp') return DEFAULT_SMTP_CONFIG as ProviderConfigMap[K];
  return getDefaultAiConfig(providerKey as AiProviderKey) as ProviderConfigMap[K];
}

function toDto<K extends PlatformProviderKey>(
  providerKey: K,
  row?: {
    enabled: boolean;
    configJson: string;
    encryptedSecret: string | null;
    secretHint: string | null;
    lastTestStatus: string | null;
    lastTestMessage: string | null;
    lastTestedAt: Date | null;
    updatedBy: string;
    updatedAt: Date;
  }
): PlatformSettingRecordDto<K> {
  const defaults = getDefaultConfigForProvider(providerKey);
  const statusRaw = row?.lastTestStatus;
  const lastTestStatus: TestStatus =
    statusRaw === 'OK' || statusRaw === 'FAILED' ? statusRaw : 'UNTESTED';

  return {
    providerKey,
    group: getGroupForProvider(providerKey),
    enabled: row?.enabled ?? (providerKey === 'sql'),
    config: safeParseJson(row?.configJson, defaults),
    hasSecret: Boolean(row?.encryptedSecret),
    secretHint: row?.secretHint ?? null,
    lastTestStatus,
    lastTestMessage: row?.lastTestMessage ?? null,
    lastTestedAt: row?.lastTestedAt ? row.lastTestedAt.toISOString() : null,
    updatedBy: row?.updatedBy ?? 'Sistem',
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
  };
}

async function recordAudit(
  ctx: TenantRequestContext,
  action: string,
  result: 'SUCCESS' | 'FAILED',
  details: string
): Promise<void> {
  try {
    await prisma.packageAuditLog.create({
      data: {
        tenantId: 'platform',
        websiteId: 'platform',
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action,
        packageHash: '',
        sectionsJson: '["platform-settings"]',
        result,
        details: details.slice(0, 500),
      },
    });
  } catch {
    // Do not block settings flows on audit write glitches
  }
}

export function assertSuperAdminContext(ctx: TenantRequestContext): void {
  if (ctx.actorRole !== 'SuperAdmin') {
    throw new HttpApiError(
      403,
      'FORBIDDEN',
      'Bu əməliyyat yalnız SuperAdmin roluna malik istifadəçilər üçün icazəlidir.'
    );
  }
}

export async function getPlatformSettingsOverview(
  ctx: TenantRequestContext
): Promise<PlatformSettingsOverviewDto> {
  assertSuperAdminContext(ctx);
  await bootstrapDatabase();

  const rows = await prisma.platformIntegrationSetting.findMany({
    where: { providerKey: { in: [...ALL_PROVIDER_KEYS] } },
  });
  const byKey = new Map(rows.map((row) => [row.providerKey, row]));

  const ai = {} as Record<AiProviderKey, PlatformSettingRecordDto<AiProviderKey>>;
  for (const key of AI_PROVIDER_KEYS) {
    ai[key] = toDto(key, byKey.get(key));
  }

  return {
    vaultPersistent: isPersistentVaultKeyConfigured(),
    settings: {
      sql: toDto('sql', byKey.get('sql')),
      smtp: toDto('smtp', byKey.get('smtp')),
      ai,
    },
  };
}

export async function savePlatformSetting(
  ctx: TenantRequestContext,
  rawProviderKey: string,
  rawPayload: unknown
): Promise<PlatformSettingRecordDto> {
  assertSuperAdminContext(ctx);
  await bootstrapDatabase();

  if (!isValidProviderKey(rawProviderKey)) {
    throw new HttpApiError(400, 'INVALID_PROVIDER', 'Bilinməyən inteqrasiya provayderi.');
  }

  const envelope = mutationEnvelopeSchema.parse(rawPayload);
  const validatedConfig = parseProviderConfig(rawProviderKey, envelope.config);
  const group = getGroupForProvider(rawProviderKey);

  const existing = await prisma.platformIntegrationSetting.findUnique({
    where: { providerKey: rawProviderKey },
  });

  const incomingSecret =
    typeof envelope.secret === 'string' && envelope.secret.trim().length > 0
      ? envelope.secret.trim()
      : null;

  const nextEncryptedSecret = incomingSecret
    ? encryptSecret(incomingSecret)
    : existing?.encryptedSecret ?? null;
  const nextSecretHint = incomingSecret
    ? buildSecretHint(incomingSecret)
    : existing?.secretHint ?? null;

  // Enforce required API key hint for cloud AI only when explicitly enabling without any saved key
  if (envelope.enabled && isAiProviderKey(rawProviderKey)) {
    const meta = AI_PROVIDER_METADATA[rawProviderKey];
    if (meta.requiresApiKey && !nextEncryptedSecret) {
      throw new HttpApiError(
        422,
        'API_KEY_REQUIRED',
        `${meta.name} provayderini aktivləşdirmək üçün API açarı daxil edilməlidir.`
      );
    }
  }

  const saved = await prisma.platformIntegrationSetting.upsert({
    where: { providerKey: rawProviderKey },
    create: {
      group,
      providerKey: rawProviderKey,
      enabled: envelope.enabled,
      configJson: JSON.stringify(validatedConfig),
      encryptedSecret: nextEncryptedSecret,
      secretHint: nextSecretHint,
      lastTestStatus: 'UNTESTED',
      updatedBy: ctx.actorName,
    },
    update: {
      group,
      enabled: envelope.enabled,
      configJson: JSON.stringify(validatedConfig),
      encryptedSecret: nextEncryptedSecret,
      secretHint: nextSecretHint,
      updatedBy: ctx.actorName,
    },
  });

  await recordAudit(
    ctx,
    'PLATFORM_SETTING_UPDATED',
    'SUCCESS',
    `Provayder: ${rawProviderKey}, aktiv: ${envelope.enabled}, açar yeniləndi: ${Boolean(incomingSecret)}`
  );

  return toDto(rawProviderKey, saved);
}

export async function clearPlatformSettingSecret(
  ctx: TenantRequestContext,
  rawProviderKey: string
): Promise<PlatformSettingRecordDto> {
  assertSuperAdminContext(ctx);
  await bootstrapDatabase();

  if (!isValidProviderKey(rawProviderKey)) {
    throw new HttpApiError(400, 'INVALID_PROVIDER', 'Bilinməyən inteqrasiya provayderi.');
  }

  const existing = await prisma.platformIntegrationSetting.findUnique({
    where: { providerKey: rawProviderKey },
  });
  if (!existing) {
    throw new HttpApiError(404, 'SETTING_NOT_FOUND', 'Provayder ayarı tapılmadı.');
  }

  const updated = await prisma.platformIntegrationSetting.update({
    where: { providerKey: rawProviderKey },
    data: {
      encryptedSecret: null,
      secretHint: null,
      enabled: isAiProviderKey(rawProviderKey) && AI_PROVIDER_METADATA[rawProviderKey].requiresApiKey
        ? false
        : existing.enabled,
      lastTestStatus: 'UNTESTED',
      lastTestMessage: 'Saxlanılmış gizli açar silindi.',
      updatedBy: ctx.actorName,
    },
  });

  await recordAudit(
    ctx,
    'PLATFORM_SETTING_SECRET_CLEARED',
    'SUCCESS',
    `Provayder gizli açarı silindi: ${rawProviderKey}`
  );

  return toDto(rawProviderKey, updated);
}

function checkTcpPort(host: string, port: number, timeoutMs = 3000): Promise<{ ok: boolean; error?: string }> {
  if (isBlockedMetadataHost(host)) {
    return Promise.resolve({
      ok: false,
      error: 'Host ünvanı təhlükəsizlik siyasəti ilə bloklanıb.',
    });
  }

  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, error });
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, 'Bağlantı vaxtı bitdi (timeout).'));
    socket.once('error', (err) => {
      const code = (err as NodeJS.ErrnoException).code || 'NETWORK_ERROR';
      if (code === 'ECONNREFUSED') {
        finish(false, 'Server portu bağlantını rədd etdi (ECONNREFUSED).');
      } else if (code === 'ENOTFOUND') {
        finish(false, 'Server ünvanı tapılmadı (DNS ENOTFOUND).');
      } else {
        finish(false, `Şəbəkə xətası (${code}).`);
      }
    });

    socket.connect(port, host);
  });
}

async function testSqlConfig(config: SqlConfig): Promise<{ ok: boolean; message: string }> {
  if (config.engine === 'sqlite') {
    const allowedDbDir = path.resolve(process.cwd(), 'prisma');
    const candidate = path.resolve(allowedDbDir, path.basename(config.database));
    if (!candidate.startsWith(allowedDbDir + path.sep)) {
      return {
        ok: false,
        message: 'SQLite faylı yalnız layihənin prisma qovluğunda yerləşə bilər.',
      };
    }
    try {
      await prisma.$queryRawUnsafe('SELECT 1 AS ok');
      return {
        ok: true,
        message: `SQLite bağlantısı aktivdir (${path.basename(candidate)}).`,
      };
    } catch {
      return {
        ok: false,
        message: 'Aktiv SQLite bazasında test sorğusu icra oluna bilmədi.',
      };
    }
  }

  if (!config.host) {
    return { ok: false, message: 'Server host ünvanı daxil edilməlidir.' };
  }
  const tcp = await checkTcpPort(config.host, config.port, 3000);
  if (!tcp.ok) {
    return {
      ok: false,
      message: `${config.engine.toUpperCase()} (${config.host}:${config.port}) əlçatan deyil: ${tcp.error}`,
    };
  }
  return {
    ok: true,
    message: `${config.engine.toUpperCase()} portu (${config.host}:${config.port}) əlçatandır. Konfiqurasiya strukturu doğrudur.`,
  };
}

async function testSmtpConfig(config: SmtpConfig): Promise<{ ok: boolean; message: string }> {
  if (!config.host) {
    return { ok: false, message: 'SMTP server host ünvanı daxil edilməlidir.' };
  }
  if (!config.fromEmail) {
    return { ok: false, message: 'Göndərən e-poçt ünvanı daxil edilməlidir.' };
  }
  const tcp = await checkTcpPort(config.host, config.port, 3000);
  if (!tcp.ok) {
    return {
      ok: false,
      message: `SMTP (${config.host}:${config.port}) əlçatan deyil: ${tcp.error}`,
    };
  }
  return {
    ok: true,
    message: `SMTP portu (${config.host}:${config.port}, ${config.encryption.toUpperCase()}) əlçatandır.`,
  };
}

async function safeFetchStatus(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number
): Promise<{ status?: number; ok: boolean; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: controller.signal,
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, error: 'Sorğu vaxtı bitdi (timeout).' };
    }
    return { ok: false, error: 'Xarici endpoint-ə qoşulmaq mümkün olmadı.' };
  } finally {
    clearTimeout(timer);
  }
}

async function testAiConfig(
  providerKey: AiProviderKey,
  config: AiProviderConfig,
  apiKey: string | null
): Promise<{ ok: boolean; message: string }> {
  const meta = AI_PROVIDER_METADATA[providerKey];

  const urlCheck = validateEndpointUrl(config.baseUrl, {
    allowHttp: meta.isLocal,
    allowedHosts: meta.allowedHosts,
  });
  if (!urlCheck.ok) {
    return { ok: false, message: urlCheck.error };
  }

  if (meta.requiresApiKey && !apiKey) {
    return {
      ok: false,
      message: `${meta.name} üçün API açarı tapılmadı. Əvvəlcə açarı daxil edib saxlayın.`,
    };
  }

  const timeoutMs = Math.min(Math.max(config.timeoutSeconds * 1000, 3000), 8000);
  let probeUrl = '';
  const headers: Record<string, string> = {};

  switch (providerKey) {
    case 'claude':
      probeUrl = 'https://api.anthropic.com/v1/models';
      headers['x-api-key'] = apiKey || '';
      headers['anthropic-version'] = '2023-06-01';
      break;
    case 'groq':
      probeUrl = 'https://api.groq.com/openai/v1/models';
      headers['Authorization'] = `Bearer ${apiKey || ''}`;
      break;
    case 'gemini':
      probeUrl = 'https://generativelanguage.googleapis.com/v1beta/models';
      headers['x-goog-api-key'] = apiKey || '';
      break;
    case 'openai':
      probeUrl = 'https://api.openai.com/v1/models';
      headers['Authorization'] = `Bearer ${apiKey || ''}`;
      break;
    case 'grok':
      probeUrl = 'https://api.x.ai/v1/models';
      headers['Authorization'] = `Bearer ${apiKey || ''}`;
      break;
    case 'local_llm': {
      const base = urlCheck.normalized;
      probeUrl = base.endsWith('/models') ? base : `${base}/models`;
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }
      break;
    }
  }

  const probe = await safeFetchStatus(probeUrl, headers, timeoutMs);
  if (probe.ok) {
    return {
      ok: true,
      message: `${meta.name} bağlantısı uğurla təsdiqləndi (model: ${config.defaultModel}).`,
    };
  }
  if (probe.status === 401 || probe.status === 403) {
    return {
      ok: false,
      message: `${meta.name} API açarı etibarsızdır və ya icazə çatmır (HTTP ${probe.status}).`,
    };
  }
  if (probe.status) {
    return {
      ok: false,
      message: `${meta.name} serveri HTTP ${probe.status} cavabı qaytardı.`,
    };
  }
  return {
    ok: false,
    message: `${meta.name} yoxlanışı alınmadı: ${probe.error || 'Naməlum şəbəkə xətası.'}`,
  };
}

export async function testPlatformSetting(
  ctx: TenantRequestContext,
  rawProviderKey: string,
  optionalBody?: { config?: Record<string, unknown>; secret?: string }
): Promise<PlatformSettingTestResultDto> {
  assertSuperAdminContext(ctx);
  await bootstrapDatabase();

  if (!isValidProviderKey(rawProviderKey)) {
    throw new HttpApiError(400, 'INVALID_PROVIDER', 'Bilinməyən inteqrasiya provayderi.');
  }

  const start = Date.now();
  const existing = await prisma.platformIntegrationSetting.findUnique({
    where: { providerKey: rawProviderKey },
  });

  const configSource = optionalBody?.config
    ? optionalBody.config
    : safeParseJson(existing?.configJson, getDefaultConfigForProvider(rawProviderKey));
  const validatedConfig = parseProviderConfig(rawProviderKey, configSource);

  const secretToUse =
    typeof optionalBody?.secret === 'string' && optionalBody.secret.trim().length > 0
      ? optionalBody.secret.trim()
      : decryptSecret(existing?.encryptedSecret);

  let outcome: { ok: boolean; message: string };
  if (rawProviderKey === 'sql') {
    outcome = await testSqlConfig(validatedConfig as SqlConfig);
  } else if (rawProviderKey === 'smtp') {
    outcome = await testSmtpConfig(validatedConfig as SmtpConfig);
  } else {
    outcome = await testAiConfig(
      rawProviderKey as AiProviderKey,
      validatedConfig as AiProviderConfig,
      secretToUse
    );
  }

  const testedAt = new Date();
  const status: 'OK' | 'FAILED' = outcome.ok ? 'OK' : 'FAILED';

  if (existing) {
    await prisma.platformIntegrationSetting.update({
      where: { providerKey: rawProviderKey },
      data: {
        lastTestStatus: status,
        lastTestMessage: outcome.message.slice(0, 500),
        lastTestedAt: testedAt,
      },
    });
  }

  await recordAudit(
    ctx,
    'PLATFORM_SETTING_TESTED',
    outcome.ok ? 'SUCCESS' : 'FAILED',
    `Provayder testi (${rawProviderKey}): ${status}`
  );

  return {
    providerKey: rawProviderKey,
    status,
    message: outcome.message,
    testedAt: testedAt.toISOString(),
    latencyMs: Date.now() - start,
  };
}
