import { z } from 'zod';
import type {
  AiProviderConfig,
  AiProviderKey,
  CrmKeyConfig,
  CrmKeyProviderKey,
  PlatformProviderKey,
  PlatformSettingGroup,
  SmtpConfig,
  SqlConfig,
  TelegramConfig,
} from '../types';

export const CRM_KEY_PROVIDER_KEYS: readonly CrmKeyProviderKey[] = [
  'crm_pii_key',
  'crm_pii_hmac_key',
] as const;

export const AI_PROVIDER_KEYS: readonly AiProviderKey[] = [
  'claude',
  'groq',
  'gemini',
  'openai',
  'grok',
  'local_llm',
] as const;

export const ALL_PROVIDER_KEYS: readonly PlatformProviderKey[] = [
  'sql',
  'smtp',
  ...CRM_KEY_PROVIDER_KEYS,
  'telegram',
  ...AI_PROVIDER_KEYS,
] as const;

export interface AiProviderMetadata {
  key: AiProviderKey;
  name: string;
  vendor: string;
  description: string;
  defaultBaseUrl: string;
  allowedHosts: readonly string[] | null;
  defaultModel: string;
  suggestedModels: readonly string[];
  keyPlaceholder: string;
  requiresApiKey: boolean;
  isLocal: boolean;
  accentColor: string;
  orgFieldLabel: string;
}

export const AI_PROVIDER_METADATA: Record<AiProviderKey, AiProviderMetadata> = {
  claude: {
    key: 'claude',
    name: 'Claude',
    vendor: 'Anthropic',
    description: 'Kodlaşdırma, dərin təhlil və yüksək keyfiyyətli mətn generasiyası üçün',
    defaultBaseUrl: 'https://api.anthropic.com',
    allowedHosts: ['api.anthropic.com'],
    defaultModel: 'claude-3-7-sonnet-latest',
    suggestedModels: [
      'claude-3-7-sonnet-latest',
      'claude-3-5-sonnet-latest',
      'claude-3-5-haiku-latest',
      'claude-3-opus-latest',
    ],
    keyPlaceholder: 'sk-ant-api03-...',
    requiresApiKey: true,
    isLocal: false,
    accentColor: '#D97757',
    orgFieldLabel: 'Workspace ID (istəyə bağlı)',
  },
  groq: {
    key: 'groq',
    name: 'Groq',
    vendor: 'Groq LPU',
    description: 'Ultra sürətli LLM cavabları və real vaxt səs/mətn emalı',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    allowedHosts: ['api.groq.com'],
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'mixtral-8x7b-32768',
      'deepseek-r1-distill-llama-70b',
    ],
    keyPlaceholder: 'gsk_...',
    requiresApiKey: true,
    isLocal: false,
    accentColor: '#F55036',
    orgFieldLabel: 'Layihə ID (istəyə bağlı)',
  },
  gemini: {
    key: 'gemini',
    name: 'Gemini',
    vendor: 'Google AI',
    description: 'Multimodal generasiya, geniş kontekst və sürətli agent axınları',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    allowedHosts: ['generativelanguage.googleapis.com'],
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: [
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-2.0-flash',
    ],
    keyPlaceholder: 'AIzaSy...',
    requiresApiKey: true,
    isLocal: false,
    accentColor: '#4285F4',
    orgFieldLabel: 'Cloud Project ID (istəyə bağlı)',
  },
  openai: {
    key: 'openai',
    name: 'OpenAI',
    vendor: 'OpenAI',
    description: 'GPT modelləri, strukturlaşdırılmış JSON çıxışı və embeddings',
    defaultBaseUrl: 'https://api.openai.com/v1',
    allowedHosts: ['api.openai.com'],
    defaultModel: 'gpt-4o',
    suggestedModels: ['gpt-4o', 'gpt-4o-mini', 'o3-mini', 'gpt-4.1'],
    keyPlaceholder: 'sk-proj-...',
    requiresApiKey: true,
    isLocal: false,
    accentColor: '#10A37F',
    orgFieldLabel: 'Organization ID (istəyə bağlı)',
  },
  grok: {
    key: 'grok',
    name: 'Grok',
    vendor: 'xAI',
    description: 'xAI tərəfindən yaradılmış canlı bilik və dərin düşünmə modelləri',
    defaultBaseUrl: 'https://api.x.ai/v1',
    allowedHosts: ['api.x.ai'],
    defaultModel: 'grok-2-latest',
    suggestedModels: ['grok-2-latest', 'grok-2-vision-1212', 'grok-beta'],
    keyPlaceholder: 'xai-...',
    requiresApiKey: true,
    isLocal: false,
    accentColor: '#A1A1AA',
    orgFieldLabel: 'Team ID (istəyə bağlı)',
  },
  local_llm: {
    key: 'local_llm',
    name: 'Local LLM',
    vendor: 'Ollama / LM Studio / vLLM',
    description: 'Yerli serverdə və ya özəl şəbəkədə işləyən OpenAI-uyğun endpoint',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    allowedHosts: null,
    defaultModel: 'llama3.2',
    suggestedModels: ['llama3.2', 'qwen2.5-coder:7b', 'mistral', 'deepseek-r1:8b'],
    keyPlaceholder: 'İstəyə bağlı Bearer token',
    requiresApiKey: false,
    isLocal: true,
    accentColor: '#8B5CF6',
    orgFieldLabel: 'Server etiketi (istəyə bağlı)',
  },
};

export const DEFAULT_SQL_CONFIG: SqlConfig = {
  engine: 'sqlite',
  host: '',
  port: 5432,
  database: 'dev.db',
  username: '',
  ssl: false,
  connectionStringOverride: '',
  notes: '',
};

export const DEFAULT_SMTP_CONFIG: SmtpConfig = {
  host: '',
  port: 587,
  encryption: 'tls',
  username: '',
  fromEmail: '',
  fromName: 'Web Onlive',
  replyToEmail: '',
  notes: '',
};

export const DEFAULT_CRM_KEY_CONFIG: CrmKeyConfig = {
  notes: '',
};

export const DEFAULT_TELEGRAM_CONFIG: TelegramConfig = {
  defaultChatId: '',
  notes: '',
};

export function getDefaultAiConfig(key: AiProviderKey): AiProviderConfig {
  const meta = AI_PROVIDER_METADATA[key];
  return {
    baseUrl: meta.defaultBaseUrl,
    defaultModel: meta.defaultModel,
    timeoutSeconds: meta.isLocal ? 60 : 30,
    maxTokens: 2048,
    temperature: 0.7,
    organizationOrProjectId: '',
    notes: '',
  };
}

export function getGroupForProvider(providerKey: PlatformProviderKey): PlatformSettingGroup {
  if (providerKey === 'sql') return 'sql';
  if (providerKey === 'smtp') return 'smtp';
  if (
    providerKey === 'crm_pii_key' ||
    providerKey === 'crm_pii_hmac_key' ||
    providerKey === 'telegram'
  ) {
    return 'crm';
  }
  return 'ai';
}

export function isCrmKeyProviderKey(value: string): value is CrmKeyProviderKey {
  return (CRM_KEY_PROVIDER_KEYS as readonly string[]).includes(value);
}

export function isValidProviderKey(value: string): value is PlatformProviderKey {
  return (ALL_PROVIDER_KEYS as readonly string[]).includes(value);
}

export function isAiProviderKey(value: string): value is AiProviderKey {
  return (AI_PROVIDER_KEYS as readonly string[]).includes(value);
}

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  '169.254.170.2',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  '100.100.100.200',
  '0.0.0.0',
]);

export function isBlockedMetadataHost(rawHost: string): boolean {
  const normalized = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) return false;
  if (BLOCKED_METADATA_HOSTS.has(normalized)) return true;
  if (normalized.startsWith('169.254.')) return true;
  if (normalized.startsWith('fe80:')) return true;
  return false;
}

export function validateEndpointUrl(
  rawUrl: string,
  options: { allowHttp: boolean; allowedHosts: readonly string[] | null }
): { ok: true; normalized: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Endpoint URL boş ola bilməz.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Düzgün URL formatı daxil edin (məs. https://...).' };
  }

  const allowedProtocols = options.allowHttp ? ['http:', 'https:'] : ['https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    return {
      ok: false,
      error: options.allowHttp
        ? 'Yalnız http:// və ya https:// protokollarına icazə verilir.'
        : 'Təhlükəsizlik üçün bu provayderdə yalnız https:// istifadə edilməlidir.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: 'URL daxilində istifadəçi adı və ya şifrə yazmaq qadağandır.',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (isBlockedMetadataHost(hostname)) {
    return {
      ok: false,
      error: 'Bu host ünvanı təhlükəsizlik siyasəti ilə bloklanıb.',
    };
  }

  if (options.allowedHosts && !options.allowedHosts.includes(hostname)) {
    return {
      ok: false,
      error: `Yalnız rəsmi hostlara icazə verilir: ${options.allowedHosts.join(', ')}`,
    };
  }

  return { ok: true, normalized: parsed.toString().replace(/\/+$/, '') };
}

export function isValidEmailOptional(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return true;
  return z.string().email().safeParse(trimmed).success;
}

export const sqlConfigSchema = z
  .object({
    engine: z.enum(['sqlite', 'postgresql', 'mysql']),
    host: z.string().trim().max(255).default(''),
    port: z.coerce.number().int().min(1).max(65535).default(5432),
    database: z.string().trim().min(1, 'Baza adı və ya fayl yolu tələb olunur').max(255),
    username: z.string().trim().max(160).default(''),
    ssl: z.boolean().default(false),
    connectionStringOverride: z.string().trim().max(600).default(''),
    notes: z.string().trim().max(1000).default(''),
  })
  .superRefine((data, ctx) => {
    if (data.engine !== 'sqlite') {
      if (!data.host) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['host'],
          message: 'PostgreSQL / MySQL üçün server hostu tələb olunur.',
        });
      } else if (isBlockedMetadataHost(data.host)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['host'],
          message: 'Bu server ünvanı təhlükəsizlik səbəbilə bloklanıb.',
        });
      }
    } else if (data.database.includes('..') || data.database.startsWith('/')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['database'],
        message: 'SQLite fayl adı nisbi olmalıdır (məs. dev.db), ".." və "/" qadağandır.',
      });
    }

    if (data.connectionStringOverride) {
      const lower = data.connectionStringOverride.toLowerCase();
      if (
        !lower.startsWith('postgresql://') &&
        !lower.startsWith('postgres://') &&
        !lower.startsWith('mysql://') &&
        !lower.startsWith('file:')
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['connectionStringOverride'],
          message:
            'Connection string postgresql://, mysql:// və ya file: ilə başlamalıdır.',
        });
      }
    }
  });

export const smtpConfigSchema = z
  .object({
    host: z.string().trim().max(255).default(''),
    port: z.coerce.number().int().min(1).max(65535).default(587),
    encryption: z.enum(['none', 'tls', 'ssl']).default('tls'),
    username: z.string().trim().max(255).default(''),
    fromEmail: z.string().trim().max(255).default(''),
    fromName: z.string().trim().max(120).default('Web Onlive'),
    replyToEmail: z.string().trim().max(255).default(''),
    notes: z.string().trim().max(1000).default(''),
  })
  .superRefine((data, ctx) => {
    if (data.host && isBlockedMetadataHost(data.host)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['host'],
        message: 'Bu SMTP host ünvanı təhlükəsizlik səbəbilə bloklanıb.',
      });
    }
    if (!isValidEmailOptional(data.fromEmail)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fromEmail'],
        message: 'Göndərən e-poçt ünvanı düzgün deyil.',
      });
    }
    if (!isValidEmailOptional(data.replyToEmail)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['replyToEmail'],
        message: 'Cavab (Reply-To) e-poçt ünvanı düzgün deyil.',
      });
    }
  });

export function buildAiConfigSchema(providerKey: AiProviderKey) {
  const meta = AI_PROVIDER_METADATA[providerKey];
  return z
    .object({
      baseUrl: z.string().trim().max(500).default(meta.defaultBaseUrl),
      defaultModel: z
        .string()
        .trim()
        .min(1, 'Standart model adı tələb olunur.')
        .max(160),
      timeoutSeconds: z.coerce.number().int().min(5).max(300).default(30),
      maxTokens: z.coerce.number().int().min(64).max(128000).default(2048),
      temperature: z.coerce.number().min(0).max(2).default(0.7),
      organizationOrProjectId: z.string().trim().max(160).default(''),
      notes: z.string().trim().max(1000).default(''),
    })
    .superRefine((data, ctx) => {
      const check = validateEndpointUrl(data.baseUrl, {
        allowHttp: meta.isLocal,
        allowedHosts: meta.allowedHosts,
      });
      if (!check.ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['baseUrl'],
          message: check.error,
        });
      }
    });
}

export const crmKeyConfigSchema = z.object({
  notes: z.string().trim().max(1000).default(''),
});

export const telegramConfigSchema = z
  .object({
    defaultChatId: z.string().trim().max(100).default(''),
    notes: z.string().trim().max(1000).default(''),
  })
  .superRefine((data, ctx) => {
    if (data.defaultChatId && !/^(-?\d+|@[a-zA-Z0-9_]{4,})$/.test(data.defaultChatId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultChatId'],
        message: 'Chat ID rəqəm (məs. -1001234567890) və ya @kanal_adı formatında olmalıdır.',
      });
    }
  });

export const mutationEnvelopeSchema = z.object({
  enabled: z.boolean(),
  config: z.record(z.string(), z.unknown()),
  secret: z.string().max(4000).optional(),
});

export function parseProviderConfig(
  providerKey: PlatformProviderKey,
  rawConfig: unknown
): SqlConfig | SmtpConfig | CrmKeyConfig | TelegramConfig | AiProviderConfig {
  if (providerKey === 'sql') {
    return sqlConfigSchema.parse(rawConfig);
  }
  if (providerKey === 'smtp') {
    return smtpConfigSchema.parse(rawConfig);
  }
  if (isCrmKeyProviderKey(providerKey)) {
    return crmKeyConfigSchema.parse(rawConfig);
  }
  if (providerKey === 'telegram') {
    return telegramConfigSchema.parse(rawConfig);
  }
  return buildAiConfigSchema(providerKey).parse(rawConfig);
}

export function maskSecretPreview(secret: string | null | undefined): string | null {
  if (!secret) return null;
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}
