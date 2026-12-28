import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  KeyRound,
  Save,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  GlassCard,
  Switch,
  Textarea,
  toast,
} from '../../../components/ui';
import {
  clearPlatformSecretApi,
  savePlatformSettingApi,
  testPlatformSettingApi,
} from '../services/platformSettingsApi';
import type {
  CrmKeyConfig,
  CrmKeyProviderKey,
  PlatformSettingRecordDto,
} from '../types';
import { SecretKeyField } from './SecretKeyField';
import { TestStatusBanner, formatAzDateTime } from './TestStatusBanner';

interface CrmKeyCardProps {
  title: string;
  envName: string;
  description: string;
  placeholder: string;
  record: PlatformSettingRecordDto<CrmKeyProviderKey>;
  onUpdated: (record: PlatformSettingRecordDto<CrmKeyProviderKey>) => void;
}

function generateRandom256BitHex(): string {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function CrmKeyCard({
  title,
  envName,
  description,
  placeholder,
  record,
  onUpdated,
}: CrmKeyCardProps) {
  const [enabled, setEnabled] = useState(record.enabled);
  const [config, setConfig] = useState<CrmKeyConfig>(record.config);
  const [secretInput, setSecretInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);

  useEffect(() => {
    setEnabled(record.enabled);
    setConfig(record.config);
  }, [record]);

  const handleGenerate = () => {
    const generated = generateRandom256BitHex();
    setSecretInput(generated);
    setEnabled(true);
    toast(
      'Yeni 256-bit açar yaradıldı',
      'info',
      'Tətbiq etmək üçün "Ayarları saxla" düyməsini sıxın.'
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await savePlatformSettingApi(record.providerKey, {
        enabled,
        config: config as unknown as Record<string, unknown>,
        secret: secretInput.trim() ? secretInput.trim() : undefined,
      });
      setSecretInput('');
      onUpdated(updated);
      toast(
        `${envName} yadda saxlanıldı`,
        'success',
        'Açar şifrələnərək bazaya yazıldı və CRM modulunda dərhal aktivləşdirildi.'
      );
    } catch (err) {
      toast(
        `${envName} saxlanılmadı`,
        'error',
        err instanceof Error ? err.message : 'Xəta baş verdi.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const result = await testPlatformSettingApi(record.providerKey, {
        config: config as unknown as Record<string, unknown>,
        secret: secretInput.trim() ? secretInput.trim() : undefined,
      });
      setLastLatencyMs(result.latencyMs);
      onUpdated({
        ...record,
        lastTestStatus: result.status,
        lastTestMessage: result.message,
        lastTestedAt: result.testedAt,
      });
      if (result.status === 'OK') {
        toast(`${envName} yoxlaması uğurludur`, 'success', result.message);
      } else {
        toast(`${envName} yoxlaması uğursuz oldu`, 'error', result.message);
      }
    } catch (err) {
      toast(
        'Test icra edilmədi',
        'error',
        err instanceof Error ? err.message : 'Xəta baş verdi.'
      );
    } finally {
      setTesting(false);
    }
  };

  const handleClearSecret = async () => {
    setClearing(true);
    try {
      const updated = await clearPlatformSecretApi(record.providerKey);
      setSecretInput('');
      onUpdated(updated);
      toast(`${envName} açarı silindi`, 'success', 'Sistem mühit dəyişəninə (.env) qayıtdı.');
    } catch (err) {
      toast(
        'Açar silinmədi',
        'error',
        err instanceof Error ? err.message : 'Xəta baş verdi.'
      );
    } finally {
      setClearing(false);
    }
  };

  return (
    <GlassCard className="p-6 flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--wo-glass-border)] pb-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-[#FF4E00]/15 border border-[#FF4E00]/30 flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5 text-[#FF4E00]" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-bold text-[var(--wo-text-primary)]">
                {title}
              </h3>
              <code className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/[0.06] text-[var(--wo-text-secondary)]">
                {envName}
              </code>
              <Badge tone={enabled && record.hasSecret ? 'success' : 'neutral'}>
                {enabled && record.hasSecret ? 'Admin paneldən aktiv' : 'Mühit dəyişəni (.env)'}
              </Badge>
            </div>
            <p className="text-xs text-[var(--wo-text-muted)]">{description}</p>
          </div>
        </div>

        <Switch
          checked={enabled}
          onChange={setEnabled}
          label="Admin paneldən tətbiq et"
        />
      </div>

      <TestStatusBanner
        status={record.lastTestStatus}
        message={record.lastTestMessage}
        testedAt={record.lastTestedAt}
        latencyMs={lastLatencyMs}
      />

      <div className="flex flex-col gap-3">
        <SecretKeyField
          label={envName}
          placeholder={placeholder}
          value={secretInput}
          onChange={setSecretInput}
          hasSecret={record.hasSecret}
          secretHint={record.secretHint}
          onClearSecret={handleClearSecret}
          clearing={clearing}
          hint="Minimum 16 simvol (32+ simvol / 256-bit hex tövsiyə olunur). Serverdə AES-256-GCM ilə şifrələnərək saxlanılır."
        />
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleGenerate}
            leftIcon={<Sparkles className="w-3.5 h-3.5 text-[#FF4E00]" aria-hidden="true" />}
          >
            Təsadüfi 256-bit açar yarat
          </Button>
        </div>
      </div>

      <Textarea
        label="Admin qeydləri"
        value={config.notes}
        onChange={(e) => setConfig((prev) => ({ ...prev, notes: e.target.value }))}
        placeholder="Məs. açarın yaradılma tarixi və ya rotasiya qeydi..."
        rows={2}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[var(--wo-glass-border)] pt-4">
        <div className="flex items-center gap-2 text-xs text-[var(--wo-text-muted)]">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
          <span>
            Son yenilənmə:{' '}
            <strong className="text-[var(--wo-text-secondary)]">
              {formatAzDateTime(record.updatedAt)}
            </strong>{' '}
            · {record.updatedBy}
          </span>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            variant="secondary"
            onClick={handleTest}
            loading={testing}
            leftIcon={<Activity className="w-4 h-4" aria-hidden="true" />}
          >
            Açarı yoxla
          </Button>
          <Button
            variant="primary"
            onClick={handleSave}
            loading={saving}
            leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
          >
            Ayarları saxla
          </Button>
        </div>
      </div>
    </GlassCard>
  );
}

interface CrmSecuritySettingsPanelProps {
  crmPiiKey: PlatformSettingRecordDto<'crm_pii_key'>;
  crmPiiHmacKey: PlatformSettingRecordDto<'crm_pii_hmac_key'>;
  onUpdated: (record: PlatformSettingRecordDto<CrmKeyProviderKey>) => void;
}

export function CrmSecuritySettingsPanel({
  crmPiiKey,
  crmPiiHmacKey,
  onUpdated,
}: CrmSecuritySettingsPanelProps) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3.5 text-xs text-amber-800 dark:text-amber-200">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" aria-hidden="true" />
        <div className="flex flex-col gap-1">
          <span className="font-semibold">Açarların dəyişdirilməsi haqqında vacib xəbərdarlıq</span>
          <span className="opacity-90 leading-relaxed">
            Mövcud CRM müştərilərinin telefon və e-poçt məlumatları aktiv{' '}
            <code className="font-mono px-1 rounded bg-black/10 dark:bg-white/10">CRM_PII_KEY</code>{' '}
            ilə şifrələnir, dublikat yoxlanışı isə{' '}
            <code className="font-mono px-1 rounded bg-black/10 dark:bg-white/10">CRM_PII_HMAC_KEY</code>{' '}
            ilə aparılır. Bazada artıq müştərilər varsa, açarı dəyişmək köhnə qeydlərin oxunmasına və dublikat axtarışına təsir göstərə bilər.
          </span>
        </div>
      </div>

      <CrmKeyCard
        title="CRM Fərdi Məlumatların Şifrələmə Açarı"
        envName="CRM_PII_KEY"
        description="CRM müştərilərinin telefon nömrələri və e-poçt ünvanlarını AES-256-GCM ilə şifrələmək üçün istifadə olunur."
        placeholder="Minimum 32 simvolluq təhlükəsiz şifrələmə açarı"
        record={crmPiiKey}
        onUpdated={onUpdated}
      />

      <CrmKeyCard
        title="CRM Blind-Index (Dublikat Axtarış) Açarı"
        envName="CRM_PII_HMAC_KEY"
        description="Telefon və e-poçtu açmadan dublikat müştəriləri HMAC-SHA256 ilə sürətli tapmaq üçün istifadə olunur."
        placeholder="Minimum 32 simvolluq ayrı HMAC açarı"
        record={crmPiiHmacKey}
        onUpdated={onUpdated}
      />
    </div>
  );
}
