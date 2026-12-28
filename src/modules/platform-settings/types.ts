export type PlatformSettingGroup = 'sql' | 'smtp' | 'ai' | 'crm';

export type CrmKeyProviderKey = 'crm_pii_key' | 'crm_pii_hmac_key';

export type AiProviderKey =
  | 'claude'
  | 'groq'
  | 'gemini'
  | 'openai'
  | 'grok'
  | 'local_llm';

export type PlatformProviderKey =
  | 'sql'
  | 'smtp'
  | CrmKeyProviderKey
  | 'telegram'
  | AiProviderKey;

export type TestStatus = 'OK' | 'FAILED' | 'UNTESTED';

export type SqlEngine = 'sqlite' | 'postgresql' | 'mysql';
export type SmtpEncryption = 'none' | 'tls' | 'ssl';

export interface SqlConfig {
  engine: SqlEngine;
  host: string;
  port: number;
  database: string;
  username: string;
  ssl: boolean;
  connectionStringOverride: string;
  notes: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  encryption: SmtpEncryption;
  username: string;
  fromEmail: string;
  fromName: string;
  replyToEmail: string;
  notes: string;
}

export interface CrmKeyConfig {
  notes: string;
}

export interface TelegramConfig {
  defaultChatId: string;
  notes: string;
}

export interface AiProviderConfig {
  baseUrl: string;
  defaultModel: string;
  timeoutSeconds: number;
  maxTokens: number;
  temperature: number;
  organizationOrProjectId: string;
  notes: string;
}

export type ProviderConfigMap = {
  sql: SqlConfig;
  smtp: SmtpConfig;
  crm_pii_key: CrmKeyConfig;
  crm_pii_hmac_key: CrmKeyConfig;
  telegram: TelegramConfig;
  claude: AiProviderConfig;
  groq: AiProviderConfig;
  gemini: AiProviderConfig;
  openai: AiProviderConfig;
  grok: AiProviderConfig;
  local_llm: AiProviderConfig;
};

export interface PlatformSettingRecordDto<K extends PlatformProviderKey = PlatformProviderKey> {
  providerKey: K;
  group: PlatformSettingGroup;
  enabled: boolean;
  config: ProviderConfigMap[K];
  hasSecret: boolean;
  secretHint: string | null;
  lastTestStatus: TestStatus;
  lastTestMessage: string | null;
  lastTestedAt: string | null;
  updatedBy: string;
  updatedAt: string | null;
}

export interface PlatformSettingsOverviewDto {
  vaultPersistent: boolean;
  settings: {
    sql: PlatformSettingRecordDto<'sql'>;
    smtp: PlatformSettingRecordDto<'smtp'>;
    crmPiiKey: PlatformSettingRecordDto<'crm_pii_key'>;
    crmPiiHmacKey: PlatformSettingRecordDto<'crm_pii_hmac_key'>;
    telegram: PlatformSettingRecordDto<'telegram'>;
    ai: Record<AiProviderKey, PlatformSettingRecordDto<AiProviderKey>>;
  };
}

export interface PlatformSettingMutationPayload {
  enabled: boolean;
  config: Record<string, unknown>;
  /**
   * Non-empty value replaces the encrypted secret; omitted or empty preserves the existing secret.
   */
  secret?: string;
}

export interface PlatformSettingTestResultDto {
  providerKey: PlatformProviderKey;
  status: 'OK' | 'FAILED';
  message: string;
  testedAt: string;
  latencyMs: number;
}
