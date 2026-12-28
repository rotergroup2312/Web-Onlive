import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Database,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  GlassCard,
  Skeleton,
  Tabs,
  toast,
} from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { AiProvidersPanel } from '../components/AiProvidersPanel';
import { CrmSecuritySettingsPanel } from '../components/CrmSecuritySettingsPanel';
import { SmtpSettingsPanel } from '../components/SmtpSettingsPanel';
import { SqlSettingsPanel } from '../components/SqlSettingsPanel';
import { TelegramSettingsPanel } from '../components/TelegramSettingsPanel';
import { fetchPlatformSettings } from '../services/platformSettingsApi';
import { AI_PROVIDER_KEYS } from '../services/settingsValidation';
import type {
  AiProviderKey,
  CrmKeyProviderKey,
  PlatformSettingRecordDto,
  PlatformSettingsOverviewDto,
} from '../types';

type ActiveSettingsTab = 'sql' | 'smtp' | 'crm' | 'ai';

export default function PlatformSettingsPage() {
  const role = useAuthStore((s) => s.user.role);
  const isSuperAdmin = role === 'SuperAdmin';

  const [activeTab, setActiveTab] = useState<ActiveSettingsTab>('sql');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<PlatformSettingsOverviewDto | null>(null);

  const loadSettings = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoading(false);
      setOverview(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPlatformSettings();
      setOverview(data);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Ayarları yükləmək mümkün olmadı.';
      setError(msg);
      toast('Yükləmə xətası', 'error', msg);
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  if (!isSuperAdmin) {
    return (
      <div className="max-w-3xl mx-auto py-12 px-4">
        <GlassCard className="p-8 sm:p-10 flex flex-col items-center text-center gap-5 border-red-500/25">
          <div className="w-16 h-16 rounded-3xl bg-red-500/12 border border-red-500/30 flex items-center justify-center">
            <ShieldAlert className="w-8 h-8 text-red-500" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-2 max-w-md">
            <h1 className="text-xl font-bold text-[var(--wo-text-primary)]">
              Giriş Məhdudlaşdırılıb
            </h1>
            <p className="text-sm text-[var(--wo-text-muted)] leading-relaxed">
              SQL verilənlər bazası, SMTP e-poçt serveri və AI API açarları yalnız{' '}
              <strong className="text-[var(--wo-text-primary)]">SuperAdmin</strong>{' '}
              roluna malik istifadəçilər tərəfindən idarə edilə bilər.
            </p>
          </div>
          <Badge tone="danger">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            Cari rol: {role}
          </Badge>
        </GlassCard>
      </div>
    );
  }

  const aiRecords = overview?.settings.ai;
  const activeAiCount = aiRecords
    ? AI_PROVIDER_KEYS.filter((k) => aiRecords[k].enabled).length
    : 0;
  const configuredAiCount = aiRecords
    ? AI_PROVIDER_KEYS.filter((k) => aiRecords[k].hasSecret).length
    : 0;

  const handleSqlUpdated = (updated: PlatformSettingRecordDto<'sql'>) => {
    setOverview((prev) =>
      prev
        ? {
            ...prev,
            settings: { ...prev.settings, sql: updated },
          }
        : prev
    );
  };

  const handleSmtpUpdated = (updated: PlatformSettingRecordDto<'smtp'>) => {
    setOverview((prev) =>
      prev
        ? {
            ...prev,
            settings: { ...prev.settings, smtp: updated },
          }
        : prev
    );
  };

  const handleCrmKeyUpdated = (
    updated: PlatformSettingRecordDto<CrmKeyProviderKey>
  ) => {
    setOverview((prev) =>
      prev
        ? {
            ...prev,
            settings: {
              ...prev.settings,
              crmPiiKey:
                updated.providerKey === 'crm_pii_key'
                  ? (updated as PlatformSettingRecordDto<'crm_pii_key'>)
                  : prev.settings.crmPiiKey,
              crmPiiHmacKey:
                updated.providerKey === 'crm_pii_hmac_key'
                  ? (updated as PlatformSettingRecordDto<'crm_pii_hmac_key'>)
                  : prev.settings.crmPiiHmacKey,
            },
          }
        : prev
    );
  };

  const handleTelegramUpdated = (
    updated: PlatformSettingRecordDto<'telegram'>
  ) => {
    setOverview((prev) =>
      prev
        ? {
            ...prev,
            settings: { ...prev.settings, telegram: updated },
          }
        : prev
    );
  };

  const handleAiUpdated = (
    updated: PlatformSettingRecordDto<AiProviderKey>
  ) => {
    setOverview((prev) =>
      prev
        ? {
            ...prev,
            settings: {
              ...prev.settings,
              ai: {
                ...prev.settings.ai,
                [updated.providerKey]: updated,
              },
            },
          }
        : prev
    );
  };

  const crmConfiguredCount = overview
    ? [
        overview.settings.crmPiiKey.hasSecret,
        overview.settings.crmPiiHmacKey.hasSecret,
        overview.settings.telegram.hasSecret,
      ].filter(Boolean).length
    : 0;

  return (
    <div className="flex flex-col gap-6 pb-8">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--wo-text-primary)]">
              Platforma Ayarları
            </h1>
            <Badge tone="brand">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Yalnız SuperAdmin
            </Badge>
          </div>
          <p className="text-sm text-[var(--wo-text-muted)]">
            SQL (SQLite / PostgreSQL / MySQL), SMTP, CRM şifrələmə açarları, Telegram Bot və AI API açarlarının mərkəzi idarəetməsi
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => void loadSettings()}
          loading={loading}
          leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
        >
          Yenilə
        </Button>
      </div>

      {overview && !overview.vaultPersistent && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3.5 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" aria-hidden="true" />
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold">
              Müvəqqəti şifrələmə açarı aktivdir
            </span>
            <span className="opacity-90">
              İstehsalat mühitində server yenidən başladıqda şifrələnmiş API açarlarının oxunaqlı qalması üçün server mühit dəyişənlərində{' '}
              <code className="font-mono px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10">
                PLATFORM_SECRETS_KEY
              </code>{' '}
              təyin edin.
            </span>
          </div>
        </div>
      )}

      {overview && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <GlassCard className="p-4 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#FF4E00]/15 border border-[#FF4E00]/30 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5 text-[#FF4E00]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs text-[var(--wo-text-muted)]">SQL Bazası</div>
              <div className="text-sm font-bold text-[var(--wo-text-primary)] truncate">
                {overview.settings.sql.config.engine === 'postgresql'
                  ? 'PostgreSQL'
                  : overview.settings.sql.config.engine === 'mysql'
                    ? 'MySQL'
                    : 'SQLite'}
              </div>
              <div className="text-[11px] text-[var(--wo-text-secondary)]">
                {overview.settings.sql.enabled ? 'Aktiv' : 'Passiv'}
              </div>
            </div>
          </GlassCard>

          <GlassCard className="p-4 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5 text-sky-400" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs text-[var(--wo-text-muted)]">SMTP Server</div>
              <div className="text-sm font-bold text-[var(--wo-text-primary)] truncate">
                {overview.settings.smtp.config.host || 'Təyin edilməyib'}
              </div>
              <div className="text-[11px] text-[var(--wo-text-secondary)]">
                {overview.settings.smtp.enabled ? 'Aktiv' : 'Passiv'}
              </div>
            </div>
          </GlassCard>

          <GlassCard className="p-4 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5 text-violet-400" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs text-[var(--wo-text-muted)]">AI Provayderlər</div>
              <div className="text-sm font-bold text-[var(--wo-text-primary)] tabular-nums">
                {activeAiCount} / {AI_PROVIDER_KEYS.length} aktiv
              </div>
              <div className="text-[11px] text-[var(--wo-text-secondary)] tabular-nums">
                {configuredAiCount} açar saxlanılıb
              </div>
            </div>
          </GlassCard>

          <GlassCard className="p-4 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs text-[var(--wo-text-muted)]">Şifrələmə Anbarı</div>
              <div className="text-sm font-bold text-[var(--wo-text-primary)]">
                AES-256-GCM
              </div>
              <div className="text-[11px] text-[var(--wo-text-secondary)]">
                {overview.vaultPersistent ? 'Daimi açar' : 'Sessiya açarı'}
              </div>
            </div>
          </GlassCard>
        </div>
      )}

      <div className="flex items-center justify-between flex-wrap gap-3">
        <Tabs
          activeId={activeTab}
          onChange={(id) => setActiveTab(id as ActiveSettingsTab)}
          items={[
            {
              id: 'sql',
              label: 'SQL / MySQL',
              icon: <Database className="w-4 h-4" aria-hidden="true" />,
            },
            {
              id: 'smtp',
              label: 'SMTP (E-poçt)',
              icon: <Mail className="w-4 h-4" aria-hidden="true" />,
            },
            {
              id: 'crm',
              label: 'CRM & Telegram',
              count: crmConfiguredCount > 0 ? crmConfiguredCount : undefined,
              icon: <KeyRound className="w-4 h-4" aria-hidden="true" />,
            },
            {
              id: 'ai',
              label: 'AI API Provayderləri',
              count: AI_PROVIDER_KEYS.length,
              icon: <Bot className="w-4 h-4" aria-hidden="true" />,
            },
          ]}
        />
      </div>

      {loading && (
        <GlassCard className="p-6 flex flex-col gap-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-12 w-full" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
          <Skeleton className="h-24 w-full" />
        </GlassCard>
      )}

      {!loading && error && (
        <GlassCard className="p-6 flex flex-col items-start gap-3 border-red-500/30">
          <div className="flex items-center gap-2 text-red-500 font-semibold text-sm">
            <ShieldAlert className="w-4 h-4" aria-hidden="true" />
            {error}
          </div>
          <Button variant="secondary" size="sm" onClick={() => void loadSettings()}>
            Yenidən cəhd et
          </Button>
        </GlassCard>
      )}

      {!loading && !error && overview && (
        <>
          {activeTab === 'sql' && (
            <SqlSettingsPanel
              record={overview.settings.sql}
              onUpdated={handleSqlUpdated}
            />
          )}
          {activeTab === 'smtp' && (
            <SmtpSettingsPanel
              record={overview.settings.smtp}
              onUpdated={handleSmtpUpdated}
            />
          )}
          {activeTab === 'crm' && (
            <div className="flex flex-col gap-6">
              <CrmSecuritySettingsPanel
                crmPiiKey={overview.settings.crmPiiKey}
                crmPiiHmacKey={overview.settings.crmPiiHmacKey}
                onUpdated={handleCrmKeyUpdated}
              />
              <TelegramSettingsPanel
                record={overview.settings.telegram}
                onUpdated={handleTelegramUpdated}
              />
            </div>
          )}
          {activeTab === 'ai' && (
            <AiProvidersPanel
              records={overview.settings.ai}
              onUpdated={handleAiUpdated}
            />
          )}
        </>
      )}
    </div>
  );
}
