import { useEffect, useState } from 'react';
import { Activity, Mail, Save, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  GlassCard,
  Input,
  Select,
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
  PlatformSettingRecordDto,
  SmtpConfig,
  SmtpEncryption,
} from '../types';
import { SecretKeyField } from './SecretKeyField';
import { TestStatusBanner, formatAzDateTime } from './TestStatusBanner';

interface SmtpSettingsPanelProps {
  record: PlatformSettingRecordDto<'smtp'>;
  onUpdated: (record: PlatformSettingRecordDto<'smtp'>) => void;
}

const DEFAULT_PORT_BY_ENCRYPTION: Record<SmtpEncryption, number> = {
  none: 25,
  tls: 587,
  ssl: 465,
};

export function SmtpSettingsPanel({ record, onUpdated }: SmtpSettingsPanelProps) {
  const [enabled, setEnabled] = useState(record.enabled);
  const [config, setConfig] = useState<SmtpConfig>(record.config);
  const [secretInput, setSecretInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);

  useEffect(() => {
    setEnabled(record.enabled);
    setConfig(record.config);
  }, [record]);

  const handleEncryptionChange = (encryption: SmtpEncryption) => {
    setConfig((prev) => ({
      ...prev,
      encryption,
      port: DEFAULT_PORT_BY_ENCRYPTION[encryption],
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await savePlatformSettingApi('smtp', {
        enabled,
        config: config as unknown as Record<string, unknown>,
        secret: secretInput.trim() ? secretInput.trim() : undefined,
      });
      setSecretInput('');
      onUpdated(updated);
      toast('SMTP ayarları yadda saxlanıldı', 'success', 'E-poçt server konfiqurasiyası yeniləndi.');
    } catch (err) {
      toast(
        'SMTP ayarları saxlanılmadı',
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
      const result = await testPlatformSettingApi('smtp', {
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
        toast('SMTP portu əlçatandır', 'success', result.message);
      } else {
        toast('SMTP testi uğursuz oldu', 'error', result.message);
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
      const updated = await clearPlatformSecretApi('smtp');
      onUpdated(updated);
      toast('SMTP şifrəsi silindi', 'success');
    } catch (err) {
      toast(
        'Şifrə silinmədi',
        'error',
        err instanceof Error ? err.message : 'Xəta baş verdi.'
      );
    } finally {
      setClearing(false);
    }
  };

  return (
    <GlassCard className="p-6 flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--wo-glass-border)] pb-5">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#FF4E00]/15 border border-[#FF4E00]/30 flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5 text-[#FF4E00]" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">
                SMTP E-poçt Serveri
              </h2>
              <Badge tone={enabled ? 'success' : 'neutral'}>
                {enabled ? 'Aktiv' : 'Qeyri-aktiv'}
              </Badge>
            </div>
            <p className="text-xs text-[var(--wo-text-muted)]">
              Sistem bildirişləri, şifrə bərpası və müştəri e-poçtlarının göndərilməsi üçün SMTP şlüzü
            </p>
          </div>
        </div>

        <Switch
          checked={enabled}
          onChange={setEnabled}
          label="SMTP aktivdir"
        />
      </div>

      <TestStatusBanner
        status={record.lastTestStatus}
        message={record.lastTestMessage}
        testedAt={record.lastTestedAt}
        latencyMs={lastLatencyMs}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <Input
          label="SMTP Host"
          value={config.host}
          onChange={(e) => setConfig((prev) => ({ ...prev, host: e.target.value }))}
          placeholder="smtp.gmail.com"
        />

        <Input
          label="Port"
          type="number"
          min={1}
          max={65535}
          value={String(config.port)}
          onChange={(e) =>
            setConfig((prev) => ({
              ...prev,
              port: Number(e.target.value) || 587,
            }))
          }
          placeholder="587"
        />

        <Select
          label="Şifrələmə (Encryption)"
          value={config.encryption}
          onChange={(e) => handleEncryptionChange(e.target.value as SmtpEncryption)}
          options={[
            { value: 'tls', label: 'STARTTLS / TLS (Port 587)' },
            { value: 'ssl', label: 'SSL (Port 465)' },
            { value: 'none', label: 'Şifrələməsiz (Port 25)' },
          ]}
        />

        <Input
          label="SMTP İstifadəçi adı"
          value={config.username}
          onChange={(e) => setConfig((prev) => ({ ...prev, username: e.target.value }))}
          placeholder="noreply@webonlive.az"
          autoComplete="off"
        />

        <Input
          label="Göndərən E-poçt (From)"
          type="email"
          value={config.fromEmail}
          onChange={(e) => setConfig((prev) => ({ ...prev, fromEmail: e.target.value }))}
          placeholder="noreply@webonlive.az"
        />

        <Input
          label="Göndərən Adı"
          value={config.fromName}
          onChange={(e) => setConfig((prev) => ({ ...prev, fromName: e.target.value }))}
          placeholder="Web Onlive"
        />

        <Input
          label="Cavab ünvanı (Reply-To, istəyə bağlı)"
          type="email"
          value={config.replyToEmail}
          onChange={(e) => setConfig((prev) => ({ ...prev, replyToEmail: e.target.value }))}
          placeholder="support@webonlive.az"
        />
      </div>

      <SecretKeyField
        label="SMTP Şifrəsi / App Password"
        placeholder="SMTP şifrəsini və ya tətbiq açarını daxil edin"
        value={secretInput}
        onChange={setSecretInput}
        hasSecret={record.hasSecret}
        secretHint={record.secretHint}
        onClearSecret={handleClearSecret}
        clearing={clearing}
      />

      <Textarea
        label="Admin qeydləri"
        value={config.notes}
        onChange={(e) => setConfig((prev) => ({ ...prev, notes: e.target.value }))}
        placeholder="Məs. günlük göndərmə limiti, SPF/DKIM təsdiqi və s."
        rows={2}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[var(--wo-glass-border)] pt-5">
        <div className="flex items-center gap-2 text-xs text-[var(--wo-text-muted)]">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
          <span>
            Son yenilənmə: <strong className="text-[var(--wo-text-secondary)]">{formatAzDateTime(record.updatedAt)}</strong> · {record.updatedBy}
          </span>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            variant="secondary"
            onClick={handleTest}
            loading={testing}
            leftIcon={<Activity className="w-4 h-4" aria-hidden="true" />}
          >
            Port bağlantısını yoxla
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
