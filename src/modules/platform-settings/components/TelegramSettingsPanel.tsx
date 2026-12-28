import { useEffect, useState } from 'react';
import { Activity, Save, Send, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  GlassCard,
  Input,
  Switch,
  Textarea,
  toast,
} from '../../../components/ui';
import {
  clearPlatformSecretApi,
  savePlatformSettingApi,
  testPlatformSettingApi,
} from '../services/platformSettingsApi';
import type { PlatformSettingRecordDto, TelegramConfig } from '../types';
import { SecretKeyField } from './SecretKeyField';
import { TestStatusBanner, formatAzDateTime } from './TestStatusBanner';

interface TelegramSettingsPanelProps {
  record: PlatformSettingRecordDto<'telegram'>;
  onUpdated: (record: PlatformSettingRecordDto<'telegram'>) => void;
}

export function TelegramSettingsPanel({
  record,
  onUpdated,
}: TelegramSettingsPanelProps) {
  const [enabled, setEnabled] = useState(record.enabled);
  const [config, setConfig] = useState<TelegramConfig>(record.config);
  const [tokenInput, setTokenInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);

  useEffect(() => {
    setEnabled(record.enabled);
    setConfig(record.config);
  }, [record]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await savePlatformSettingApi('telegram', {
        enabled,
        config: config as unknown as Record<string, unknown>,
        secret: tokenInput.trim() ? tokenInput.trim() : undefined,
      });
      setTokenInput('');
      onUpdated(updated);
      toast(
        'Telegram ayarları yadda saxlanıldı',
        'success',
        'Bot tokeni şifrələnərək saxlanıldı və CRM bildirişlərinə bağlandı.'
      );
    } catch (err) {
      toast(
        'Telegram ayarları saxlanılmadı',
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
      const result = await testPlatformSettingApi('telegram', {
        config: config as unknown as Record<string, unknown>,
        secret: tokenInput.trim() ? tokenInput.trim() : undefined,
      });
      setLastLatencyMs(result.latencyMs);
      onUpdated({
        ...record,
        lastTestStatus: result.status,
        lastTestMessage: result.message,
        lastTestedAt: result.testedAt,
      });
      if (result.status === 'OK') {
        toast('Telegram bot təsdiqləndi', 'success', result.message);
      } else {
        toast('Telegram testi uğursuz oldu', 'error', result.message);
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
      const updated = await clearPlatformSecretApi('telegram');
      setTokenInput('');
      onUpdated(updated);
      toast('Telegram tokeni silindi', 'success');
    } catch (err) {
      toast(
        'Token silinmədi',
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
          <div className="w-11 h-11 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
            <Send className="w-5 h-5 text-sky-400" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">
                Telegram Bot Bildirişləri
              </h2>
              <code className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/[0.06] text-[var(--wo-text-secondary)]">
                TELEGRAM_BOT_TOKEN
              </code>
              <Badge tone={enabled && record.hasSecret ? 'success' : 'neutral'}>
                {enabled && record.hasSecret ? 'Aktiv' : 'Qeyri-aktiv'}
              </Badge>
            </div>
            <p className="text-xs text-[var(--wo-text-muted)]">
              CRM müraciət təyinatları, xatırlatmalar və gecikmə eskalasiyaları üçün @BotFather bot inteqrasiyası
            </p>
          </div>
        </div>

        <Switch
          checked={enabled}
          onChange={setEnabled}
          label="Telegram bildirişləri aktivdir"
        />
      </div>

      <TestStatusBanner
        status={record.lastTestStatus}
        message={record.lastTestMessage}
        testedAt={record.lastTestedAt}
        latencyMs={lastLatencyMs}
      />

      <SecretKeyField
        label="TELEGRAM_BOT_TOKEN"
        placeholder="123456789:ABCdefGHIjklMNOpqrSTUvwxyz"
        value={tokenInput}
        onChange={setTokenInput}
        hasSecret={record.hasSecret}
        secretHint={record.secretHint}
        onClearSecret={handleClearSecret}
        clearing={clearing}
        requiredWhenMissing={enabled}
        hint="BotFather-dən alınan token serverdə AES-256-GCM ilə şifrələnir və geri qaytarılmır."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Input
          label="Standart Chat / Kanal ID (istəyə bağlı)"
          value={config.defaultChatId}
          onChange={(e) =>
            setConfig((prev) => ({ ...prev, defaultChatId: e.target.value }))
          }
          placeholder="-1001234567890 və ya @sirket_bildiris"
          hint="Fərdi əməkdaş chat ID təyin edilmədikdə bildirişlər bu qrupa göndəriləcək."
        />

        <Textarea
          label="Admin qeydləri"
          value={config.notes}
          onChange={(e) => setConfig((prev) => ({ ...prev, notes: e.target.value }))}
          placeholder="Məs. əsas satış qrupu botu..."
          rows={2}
        />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[var(--wo-glass-border)] pt-5">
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
            Botu yoxla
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
