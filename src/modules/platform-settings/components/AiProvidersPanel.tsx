import { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Cpu,
  KeyRound,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  Badge,
  Button,
  GlassCard,
  Input,
  Switch,
  Textarea,
  toast,
} from '../../../components/ui';
import { cn } from '../../../lib/utils/cn';
import {
  clearPlatformSecretApi,
  savePlatformSettingApi,
  testPlatformSettingApi,
} from '../services/platformSettingsApi';
import {
  AI_PROVIDER_KEYS,
  AI_PROVIDER_METADATA,
} from '../services/settingsValidation';
import type {
  AiProviderConfig,
  AiProviderKey,
  PlatformSettingRecordDto,
} from '../types';
import { SecretKeyField } from './SecretKeyField';
import { TestStatusBanner, formatAzDateTime } from './TestStatusBanner';

interface AiProvidersPanelProps {
  records: Record<AiProviderKey, PlatformSettingRecordDto<AiProviderKey>>;
  onUpdated: (record: PlatformSettingRecordDto<AiProviderKey>) => void;
}

function renderProviderIcon(key: AiProviderKey) {
  switch (key) {
    case 'claude':
      return <Sparkles className="w-4 h-4" aria-hidden="true" />;
    case 'groq':
      return <Zap className="w-4 h-4" aria-hidden="true" />;
    case 'gemini':
      return <Bot className="w-4 h-4" aria-hidden="true" />;
    case 'openai':
      return <Cpu className="w-4 h-4" aria-hidden="true" />;
    case 'grok':
      return <Sparkles className="w-4 h-4" aria-hidden="true" />;
    case 'local_llm':
      return <Server className="w-4 h-4" aria-hidden="true" />;
  }
}

export function AiProvidersPanel({ records, onUpdated }: AiProvidersPanelProps) {
  const [selectedKey, setSelectedKey] = useState<AiProviderKey>('claude');
  const currentRecord = records[selectedKey];
  const meta = AI_PROVIDER_METADATA[selectedKey];

  const [enabled, setEnabled] = useState(currentRecord.enabled);
  const [config, setConfig] = useState<AiProviderConfig>(currentRecord.config);
  const [secretInput, setSecretInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);

  useEffect(() => {
    setEnabled(currentRecord.enabled);
    setConfig(currentRecord.config);
    setSecretInput('');
    setLastLatencyMs(null);
  }, [selectedKey, currentRecord]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await savePlatformSettingApi(selectedKey, {
        enabled,
        config: config as unknown as Record<string, unknown>,
        secret: secretInput.trim() ? secretInput.trim() : undefined,
      });
      setSecretInput('');
      onUpdated(updated);
      toast(
        `${meta.name} ayarları saxlanıldı`,
        'success',
        'AI provayder konfiqurasiyası şifrələnmiş şəkildə yeniləndi.'
      );
    } catch (err) {
      toast(
        `${meta.name} saxlanılmadı`,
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
      const result = await testPlatformSettingApi(selectedKey, {
        config: config as unknown as Record<string, unknown>,
        secret: secretInput.trim() ? secretInput.trim() : undefined,
      });
      setLastLatencyMs(result.latencyMs);
      onUpdated({
        ...currentRecord,
        lastTestStatus: result.status,
        lastTestMessage: result.message,
        lastTestedAt: result.testedAt,
      });
      if (result.status === 'OK') {
        toast(`${meta.name} bağlantısı uğurludur`, 'success', result.message);
      } else {
        toast(`${meta.name} testi uğursuz oldu`, 'error', result.message);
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
      const updated = await clearPlatformSecretApi(selectedKey);
      onUpdated(updated);
      toast(`${meta.name} API açarı silindi`, 'success');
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
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {AI_PROVIDER_KEYS.map((key) => {
          const itemMeta = AI_PROVIDER_METADATA[key];
          const item = records[key];
          const selected = key === selectedKey;

          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedKey(key)}
              className={cn(
                'text-left rounded-2xl p-4 border transition-all duration-150 cursor-pointer flex flex-col gap-3',
                selected
                  ? 'glass-surface border-[#FF4E00]/60 shadow-[0_8px_28px_rgba(255,78,0,0.16)] ring-1 ring-[#FF4E00]/30'
                  : 'glass-surface-subtle hover:border-[var(--wo-glass-border-strong)]'
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm"
                    style={{ backgroundColor: itemMeta.accentColor }}
                  >
                    {renderProviderIcon(key)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[var(--wo-text-primary)] truncate">
                      {itemMeta.name}
                    </div>
                    <div className="text-[11px] text-[var(--wo-text-muted)] truncate">
                      {itemMeta.vendor}
                    </div>
                  </div>
                </div>
                <Badge tone={item.enabled ? 'success' : 'neutral'}>
                  {item.enabled ? 'Aktiv' : 'Passiv'}
                </Badge>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--wo-glass-border)] text-[11px]">
                <span className="text-[var(--wo-text-muted)] truncate">
                  {item.config.defaultModel}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 font-medium shrink-0',
                    item.hasSecret
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[var(--wo-text-muted)]'
                  )}
                >
                  <KeyRound className="w-3 h-3" aria-hidden="true" />
                  {item.hasSecret
                    ? item.secretHint || 'Açar var'
                    : itemMeta.requiresApiKey
                      ? 'Açar yoxdur'
                      : 'İstəyə bağlı'}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <GlassCard className="p-6 flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--wo-glass-border)] pb-5">
          <div className="flex items-start gap-3.5">
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 text-white shadow-md"
              style={{ backgroundColor: meta.accentColor }}
            >
              {renderProviderIcon(selectedKey)}
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">
                  {meta.name} Konfiqurasiyası
                </h2>
                <Badge tone="info">{meta.vendor}</Badge>
                <Badge tone={enabled ? 'success' : 'neutral'}>
                  {enabled ? 'Aktiv' : 'Qeyri-aktiv'}
                </Badge>
              </div>
              <p className="text-xs text-[var(--wo-text-muted)]">{meta.description}</p>
            </div>
          </div>

          <Switch
            checked={enabled}
            onChange={setEnabled}
            label={`${meta.name} aktivdir`}
          />
        </div>

        <TestStatusBanner
          status={currentRecord.lastTestStatus}
          message={currentRecord.lastTestMessage}
          testedAt={currentRecord.lastTestedAt}
          latencyMs={lastLatencyMs}
        />

        <SecretKeyField
          label={meta.isLocal ? 'Bearer Token (istəyə bağlı)' : `${meta.name} API Açarı`}
          placeholder={meta.keyPlaceholder}
          value={secretInput}
          onChange={setSecretInput}
          hasSecret={currentRecord.hasSecret}
          secretHint={currentRecord.secretHint}
          onClearSecret={handleClearSecret}
          clearing={clearing}
          requiredWhenMissing={meta.requiresApiKey && enabled}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input
            label="Base URL / Endpoint"
            value={config.baseUrl}
            onChange={(e) => setConfig((prev) => ({ ...prev, baseUrl: e.target.value }))}
            placeholder={meta.defaultBaseUrl}
            required
            hint={
              meta.allowedHosts
                ? `Təhlükəsizlik siyasəti: yalnız ${meta.allowedHosts.join(', ')} (https://)`
                : 'Məs. http://127.0.0.1:11434/v1 (Ollama) və ya http://127.0.0.1:1234/v1 (LM Studio)'
            }
          />

          <div className="flex flex-col gap-1.5">
            <Input
              label="Standart Model"
              value={config.defaultModel}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, defaultModel: e.target.value }))
              }
              placeholder={meta.defaultModel}
              required
            />
            <div className="flex flex-wrap gap-1.5">
              {meta.suggestedModels.map((model) => (
                <button
                  key={model}
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({ ...prev, defaultModel: model }))
                  }
                  className={cn(
                    'text-[11px] px-2 py-0.5 rounded-lg border transition-colors cursor-pointer',
                    config.defaultModel === model
                      ? 'bg-[#FF4E00]/15 border-[#FF4E00]/40 text-[#FF4E00] font-semibold'
                      : 'border-[var(--wo-glass-border)] text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)]'
                  )}
                >
                  {model}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Input
            label="Timeout (saniyə)"
            type="number"
            min={5}
            max={300}
            value={String(config.timeoutSeconds)}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                timeoutSeconds: Number(e.target.value) || 30,
              }))
            }
          />

          <Input
            label="Maksimum Tokens"
            type="number"
            min={64}
            max={128000}
            value={String(config.maxTokens)}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                maxTokens: Number(e.target.value) || 2048,
              }))
            }
          />

          <Input
            label="Temperature (0 – 2)"
            type="number"
            step="0.1"
            min={0}
            max={2}
            value={String(config.temperature)}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                temperature: Number.isFinite(Number(e.target.value))
                  ? Number(e.target.value)
                  : 0.7,
              }))
            }
          />

          <Input
            label={meta.orgFieldLabel}
            value={config.organizationOrProjectId}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                organizationOrProjectId: e.target.value,
              }))
            }
            placeholder="—"
          />
        </div>

        <Textarea
          label="Admin qeydləri"
          value={config.notes}
          onChange={(e) => setConfig((prev) => ({ ...prev, notes: e.target.value }))}
          placeholder={`${meta.name} istifadəsi, kvota və ya tarif limitləri haqqında qeyd...`}
          rows={2}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[var(--wo-glass-border)] pt-5">
          <div className="flex items-center gap-2 text-xs text-[var(--wo-text-muted)]">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
            <span>
              Son yenilənmə: <strong className="text-[var(--wo-text-secondary)]">{formatAzDateTime(currentRecord.updatedAt)}</strong> · {currentRecord.updatedBy}
            </span>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <Button
              variant="secondary"
              onClick={handleTest}
              loading={testing}
              leftIcon={<Activity className="w-4 h-4" aria-hidden="true" />}
            >
              Bağlantını yoxla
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
    </div>
  );
}
