import { useEffect, useState } from 'react';
import { Activity, Database, Save, ShieldCheck } from 'lucide-react';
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
import type { PlatformSettingRecordDto, SqlConfig, SqlEngine } from '../types';
import { SecretKeyField } from './SecretKeyField';
import { TestStatusBanner, formatAzDateTime } from './TestStatusBanner';

interface SqlSettingsPanelProps {
  record: PlatformSettingRecordDto<'sql'>;
  onUpdated: (record: PlatformSettingRecordDto<'sql'>) => void;
}

const DEFAULT_PORT_BY_ENGINE: Record<SqlEngine, number> = {
  sqlite: 1,
  postgresql: 5432,
  mysql: 3306,
};

export function SqlSettingsPanel({ record, onUpdated }: SqlSettingsPanelProps) {
  const [enabled, setEnabled] = useState(record.enabled);
  const [config, setConfig] = useState<SqlConfig>(record.config);
  const [secretInput, setSecretInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);

  useEffect(() => {
    setEnabled(record.enabled);
    setConfig(record.config);
  }, [record]);

  const handleEngineChange = (engine: SqlEngine) => {
    setConfig((prev) => ({
      ...prev,
      engine,
      port: DEFAULT_PORT_BY_ENGINE[engine],
      database:
        engine === 'sqlite'
          ? prev.database || 'dev.db'
          : prev.database === 'dev.db'
            ? ''
            : prev.database,
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await savePlatformSettingApi('sql', {
        enabled,
        config: config as unknown as Record<string, unknown>,
        secret: secretInput.trim() ? secretInput.trim() : undefined,
      });
      setSecretInput('');
      onUpdated(updated);
      toast('SQL ayarları yadda saxlanıldı', 'success', 'Dəyişikliklər təhlükəsiz şəkildə yeniləndi.');
    } catch (err) {
      toast(
        'SQL ayarları saxlanılmadı',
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
      const result = await testPlatformSettingApi('sql', {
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
        toast('SQL bağlantısı təsdiqləndi', 'success', result.message);
      } else {
        toast('SQL testi uğursuz oldu', 'error', result.message);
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
      const updated = await clearPlatformSecretApi('sql');
      onUpdated(updated);
      toast('SQL şifrəsi silindi', 'success');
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

  const isSqlite = config.engine === 'sqlite';

  return (
    <GlassCard className="p-6 flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--wo-glass-border)] pb-5">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#FF4E00]/15 border border-[#FF4E00]/30 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5 text-[#FF4E00]" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">
                SQL Verilənlər Bazası
              </h2>
              <Badge tone={enabled ? 'success' : 'neutral'}>
                {enabled ? 'Aktiv' : 'Qeyri-aktiv'}
              </Badge>
            </div>
            <p className="text-xs text-[var(--wo-text-muted)]">
              SQLite, PostgreSQL və ya MySQL bağlantı parametrləri və şifrələnmiş giriş məlumatları
            </p>
          </div>
        </div>

        <Switch
          checked={enabled}
          onChange={setEnabled}
          label="Konfiqurasiya aktivdir"
        />
      </div>

      <TestStatusBanner
        status={record.lastTestStatus}
        message={record.lastTestMessage}
        testedAt={record.lastTestedAt}
        latencyMs={lastLatencyMs}
      />

      {config.engine === 'mysql' && (
        <div className="rounded-2xl border border-sky-500/25 bg-sky-500/10 px-4 py-3 text-xs text-sky-900 dark:text-sky-200 leading-relaxed">
          <strong className="font-semibold">MySQL / MariaDB bağlantı qeydi:</strong>{' '}
          Hostinger MySQL üçün standart port <code className="font-mono px-1 rounded bg-black/10 dark:bg-white/10">3306</code>-dır. Burada daxil edilən host, port, baza, istifadəçi adı və şifrə təhlükəsiz şəkildə saxlanılır və &ldquo;Bağlantını yoxla&rdquo; düyməsi ilə TCP əlçatanlığı test edilir. Aktiv Prisma mühərrikini SQLite-dan MySQL-ə keçirmək üçün serverin{' '}
          <code className="font-mono px-1 rounded bg-black/10 dark:bg-white/10">DATABASE_URL</code>{' '}
          mühit dəyişənini yeniləyib miqrasiya və restart icra edin.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <Select
          label="Baza mühərriki (Engine)"
          value={config.engine}
          onChange={(e) => handleEngineChange(e.target.value as SqlEngine)}
          options={[
            { value: 'sqlite', label: 'SQLite (Lokal fayl bazası)' },
            { value: 'postgresql', label: 'PostgreSQL' },
            { value: 'mysql', label: 'MySQL / MariaDB' },
          ]}
        />

        <Input
          label={isSqlite ? 'Baza fayl adı' : 'Baza adı (Database)'}
          value={config.database}
          onChange={(e) => setConfig((prev) => ({ ...prev, database: e.target.value }))}
          placeholder={isSqlite ? 'dev.db' : 'web_onlive_prod'}
          required
          hint={
            isSqlite
              ? 'Yalnız nisbi fayl adı daxil edin (prisma qovluğu daxilində).'
              : undefined
          }
        />

        {!isSqlite && (
          <Input
            label="Port"
            type="number"
            min={1}
            max={65535}
            value={String(config.port)}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                port: Number(e.target.value) || DEFAULT_PORT_BY_ENGINE[prev.engine],
              }))
            }
            placeholder="5432"
          />
        )}

        {!isSqlite && (
          <Input
            label="Server Host"
            value={config.host}
            onChange={(e) => setConfig((prev) => ({ ...prev, host: e.target.value }))}
            placeholder="db.company.az"
            required
          />
        )}

        {!isSqlite && (
          <Input
            label="İstifadəçi adı (Username)"
            value={config.username}
            onChange={(e) => setConfig((prev) => ({ ...prev, username: e.target.value }))}
            placeholder="postgres"
          />
        )}

        {!isSqlite && (
          <div className="flex items-end pb-1">
            <Switch
              checked={config.ssl}
              onChange={(ssl) => setConfig((prev) => ({ ...prev, ssl }))}
              label="SSL / TLS bağlantısı"
              description="Şifrələnmiş verilənlər ötürülməsi"
              className="w-full rounded-2xl border border-[var(--wo-glass-border)] bg-black/5 dark:bg-white/[0.03] px-4 py-2.5"
            />
          </div>
        )}
      </div>

      {!isSqlite && (
        <SecretKeyField
          label="Verilənlər Bazası Şifrəsi"
          placeholder="Şifrəni daxil edin"
          value={secretInput}
          onChange={setSecretInput}
          hasSecret={record.hasSecret}
          secretHint={record.secretHint}
          onClearSecret={handleClearSecret}
          clearing={clearing}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Input
          label="Connection String Override (istəyə bağlı)"
          value={config.connectionStringOverride}
          onChange={(e) =>
            setConfig((prev) => ({ ...prev, connectionStringOverride: e.target.value }))
          }
          placeholder={
            isSqlite
              ? 'file:./dev.db'
              : 'postgresql://user@host:5432/db?sslmode=require'
          }
          hint="Şifrəni URL daxilində yazmamaq və yuxarıdakı şifrə sahəsini istifadə etmək tövsiyə olunur."
        />

        <Textarea
          label="Admin qeydləri"
          value={config.notes}
          onChange={(e) => setConfig((prev) => ({ ...prev, notes: e.target.value }))}
          placeholder="Məs. əsas replikasiya serveri və ya texniki xidmət pəncərəsi..."
          rows={2}
        />
      </div>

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
  );
}
