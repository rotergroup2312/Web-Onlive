import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarClock,
  CheckCircle2,
  Download,
  FileArchive,
  Layers,
  Palette,
  Play,
  RotateCcw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  GlassCard,
  Select,
  Switch,
  toast,
} from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

import {
  ALL_PACKAGE_SECTIONS,
  THEME_ONLY_SECTIONS,
  type PackageScope,
  type PackageSection,
} from '../../../lib/package-schema/types';
import {
  downloadExportPackage,
  downloadScheduledBackupFile,
  fetchExportEstimate,
  fetchExportSchedule,
  fetchScheduledBackups,
  restoreScheduledBackupById,
  runWeeklyBackupNow,
  saveExportSchedule,
  type ExportEstimateResponse,
  type ScheduledBackupItem,
} from '../services/packageApi';

const WEEKDAY_OPTIONS = [
  { value: '1', label: 'Bazar ertəsi' },
  { value: '2', label: 'Çərşənbə axşamı' },
  { value: '3', label: 'Çərşənbə' },
  { value: '4', label: 'Cümə axşamı' },
  { value: '5', label: 'Cümə' },
  { value: '6', label: 'Şənbə' },
  { value: '0', label: 'Bazar' },
];

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => {
  const padded = String(h).padStart(2, '0');
  return { value: String(h), label: `${padded}:00` };
});

const RETENTION_OPTIONS = [
  { value: '4', label: 'Son 4 arxiv' },
  { value: '8', label: 'Son 8 arxiv' },
  { value: '12', label: 'Son 12 arxiv' },
  { value: '26', label: 'Son 26 arxiv' },
  { value: '52', label: 'Son 52 arxiv' },
];

export interface ExportPanelProps {
  onCompleted?: () => void;
}

export function ExportPanel({ onCompleted }: ExportPanelProps) {
  const { t } = useTranslation();
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());

  const [scope, setScope] = useState<PackageScope>('full');
  const [sections, setSections] = useState<PackageSection[]>([...ALL_PACKAGE_SECTIONS]);
  const [signPackage, setSignPackage] = useState(true);
  const [sourceKind, setSourceKind] = useState<'backup' | 'marketplace'>('backup');
  const [estimate, setEstimate] = useState<ExportEstimateResponse | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [dayOfWeek, setDayOfWeek] = useState<number>(0);
  const [runHour, setRunHour] = useState<number>(3);
  const [retentionCount, setRetentionCount] = useState<number>(8);
  const [nextRunAt, setNextRunAt] = useState<string | null>(null);
  const [lastRunAt, setLastRunAt] = useState<string | null>(null);
  const [lastStatus, setLastStatus] = useState<string>('IDLE');
  const [lastError, setLastError] = useState<string | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [runningBackupNow, setRunningBackupNow] = useState(false);
  const [recentArchives, setRecentArchives] = useState<ScheduledBackupItem[]>([]);
  const [restoreConfirmTarget, setRestoreConfirmTarget] =
    useState<ScheduledBackupItem | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const handleScopeChange = (nextScope: PackageScope) => {
    setScope(nextScope);
    if (nextScope === 'theme-only') {
      setSections([...THEME_ONLY_SECTIONS]);
    } else {
      setSections([...ALL_PACKAGE_SECTIONS]);
    }
  };

  const toggleSection = (sec: PackageSection) => {
    setSections((prev) => {
      if (prev.includes(sec)) {
        if (prev.length === 1) return prev; // Keep at least 1 section
        return prev.filter((item) => item !== sec);
      }
      return [...prev, sec];
    });
  };

  useEffect(() => {
    let cancelled = false;
    setEstimating(true);
    fetchExportEstimate({ scope, sections })
      .then((res) => {
        if (!cancelled) setEstimate(res);
      })
      .catch(() => {
        if (!cancelled) setEstimate(null);
      })
      .finally(() => {
        if (!cancelled) setEstimating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [scope, sections, activeOrg.id, activeWebsite.id]);

  const loadScheduleAndArchives = useCallback(async () => {
    try {
      const [sched, archivesRes] = await Promise.all([
        fetchExportSchedule(),
        fetchScheduledBackups(),
      ]);
      setScheduleEnabled(sched.enabled);
      setDayOfWeek(sched.dayOfWeek ?? 0);
      setRunHour(sched.runHour ?? 3);
      setRetentionCount(sched.retentionCount ?? 8);
      setNextRunAt(sched.nextRunAt);
      setLastRunAt(sched.lastRunAt);
      setLastStatus(sched.lastStatus ?? 'IDLE');
      setLastError(sched.lastError ?? null);
      setRecentArchives(archivesRes.backups);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadScheduleAndArchives();
  }, [loadScheduleAndArchives, activeOrg.id, activeWebsite.id]);

  const handleExport = async () => {
    setDownloading(true);
    try {
      const { fileName, blob } = await downloadExportPackage({
        scope,
        sections,
        signPackage,
        sourceKind,
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast(`${fileName} uğurla ixrac edildi`, 'success');
      onCompleted?.();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'İxrac zamanı xəta baş verdi',
        'error'
      );
    } finally {
      setDownloading(false);
    }
  };

  const persistSchedule = async (nextEnabled: boolean) => {
    setSavingSchedule(true);
    try {
      const saved = await saveExportSchedule({
        enabled: nextEnabled,
        dayOfWeek,
        runHour,
        timezone: 'Asia/Baku',
        retentionCount,
        scope,
        sections,
        signPackage,
      });
      setScheduleEnabled(saved.enabled);
      setDayOfWeek(saved.dayOfWeek);
      setRunHour(saved.runHour);
      setRetentionCount(saved.retentionCount);
      setNextRunAt(saved.nextRunAt);
      setLastRunAt(saved.lastRunAt);
      setLastStatus(saved.lastStatus);
      setLastError(saved.lastError);
      toast(t('pkg.export.scheduleSaved'), 'success');
      onCompleted?.();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Cədvəl yadda saxlanılmadı',
        'error'
      );
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleRunBackupNow = async () => {
    setRunningBackupNow(true);
    try {
      await runWeeklyBackupNow({
        scope,
        sections,
        signPackage,
        retentionCount,
      });
      toast(t('pkg.export.scheduleRunSuccess'), 'success');
      await loadScheduleAndArchives();
      onCompleted?.();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Ehtiyat nüsxə yaradılarkən xəta baş verdi',
        'error'
      );
    } finally {
      setRunningBackupNow(false);
    }
  };

  const handleArchiveDownload = async (archive: ScheduledBackupItem) => {
    try {
      const { fileName, blob } = await downloadScheduledBackupFile(archive.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Arxiv endirilə bilmədi',
        'error'
      );
    }
  };

  const handleConfirmArchiveRestore = async () => {
    if (!restoreConfirmTarget) return;
    setRestoringId(restoreConfirmTarget.id);
    try {
      await restoreScheduledBackupById(restoreConfirmTarget.id);
      toast('Həftəlik arxivdən bərpa tamamlandı', 'success');
      setRestoreConfirmTarget(null);
      await loadScheduleAndArchives();
      onCompleted?.();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Arxivdən bərpa uğursuz oldu',
        'error'
      );
    } finally {
      setRestoringId(null);
    }
  };

  const allowedSections =
    scope === 'theme-only' ? THEME_ONLY_SECTIONS : ALL_PACKAGE_SECTIONS;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2 flex flex-col gap-5">
        {/* Scope Preset Cards */}
        <GlassCard>
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-bold text-[var(--wo-text-primary)] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#FF4E00]" />
              {t('pkg.export.scopeTitle')}
            </h2>
            <Badge tone="brand">.weblive ZIP</Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleScopeChange('theme-only')}
              aria-pressed={scope === 'theme-only'}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col gap-2 ${
                scope === 'theme-only'
                  ? 'border-[#FF4E00] bg-[#FF4E00]/10 shadow-[0_8px_24px_rgba(255,78,0,0.16)]'
                  : 'border-[var(--wo-glass-border)] glass-surface-subtle hover:border-[var(--wo-glass-border-strong)]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--wo-text-primary)]">
                  <Palette className="w-4 h-4 text-[#FF4E00]" />
                  {t('pkg.export.themeOnly')}
                </span>
                {scope === 'theme-only' && (
                  <CheckCircle2 className="w-4 h-4 text-[#FF4E00]" />
                )}
              </div>
              <p className="text-xs text-[var(--wo-text-muted)] leading-relaxed">
                {t('pkg.export.themeOnlyDesc')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleScopeChange('full')}
              aria-pressed={scope === 'full'}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col gap-2 ${
                scope === 'full'
                  ? 'border-[#FF4E00] bg-[#FF4E00]/10 shadow-[0_8px_24px_rgba(255,78,0,0.16)]'
                  : 'border-[var(--wo-glass-border)] glass-surface-subtle hover:border-[var(--wo-glass-border-strong)]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--wo-text-primary)]">
                  <FileArchive className="w-4 h-4 text-[#FF4E00]" />
                  {t('pkg.export.fullBackup')}
                </span>
                {scope === 'full' && (
                  <CheckCircle2 className="w-4 h-4 text-[#FF4E00]" />
                )}
              </div>
              <p className="text-xs text-[var(--wo-text-muted)] leading-relaxed">
                {t('pkg.export.fullBackupDesc')}
              </p>
            </button>
          </div>
        </GlassCard>

        {/* Section Selection Tree */}
        <GlassCard>
          <h2 className="text-base font-bold text-[var(--wo-text-primary)] mb-3">
            {t('pkg.export.sectionsTitle')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {allowedSections.map((sec) => {
              const checked = sections.includes(sec);
              const count = estimate?.sectionCounts?.[sec];
              return (
                <div
                  key={sec}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl glass-surface-subtle border border-[var(--wo-glass-border)]"
                >
                  <Checkbox
                    checked={checked}
                    onChange={() => toggleSection(sec)}
                    label={t(`pkg.sections.${sec}`)}
                  />
                  {typeof count === 'number' && (
                    <Badge tone={checked ? 'brand' : 'neutral'}>
                      {count}
                    </Badge>
                  )}
                </div>
              );
            })}
          </div>
        </GlassCard>
      </div>

      {/* Right Column: Signing, Estimate, Download & Weekly Auto-Backup */}
      <div className="flex flex-col gap-5">
        <GlassCard className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#FF4E00]" />
            <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
              İmza və Paket Xülasəsi
            </h2>
          </div>

          <div className="p-3.5 rounded-2xl glass-surface-subtle flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--wo-text-muted)]">Aktiv sayt</span>
              <span className="font-bold text-[var(--wo-text-primary)] truncate max-w-[170px]">
                {activeWebsite.name}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--wo-text-muted)]">
                {t('pkg.export.estimatedSize')}
              </span>
              <span className="font-bold text-[var(--wo-text-primary)] tabular-nums">
                {estimating
                  ? '...'
                  : estimate
                    ? formatFileSize(estimate.estimatedBytes)
                    : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--wo-text-muted)]">
                {t('pkg.export.assetsCount')}
              </span>
              <span className="font-bold text-[var(--wo-text-primary)] tabular-nums">
                {estimate?.assetCount ?? 0} fayl
              </span>
            </div>
          </div>

          <Switch
            checked={signPackage}
            onChange={(checked) => setSignPackage(checked)}
            label={t('pkg.export.signLabel')}
          />
          <p className="text-xs text-[var(--wo-text-muted)] -mt-2">
            {t('pkg.export.signHint')}
          </p>

          {signPackage && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSourceKind('backup')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                  sourceKind === 'backup'
                    ? 'border-[#FF4E00] bg-[#FF4E00]/12 text-[#FF4E00]'
                    : 'border-[var(--wo-glass-border)] text-[var(--wo-text-secondary)]'
                }`}
              >
                Şəxsi Yedək
              </button>
              <button
                type="button"
                onClick={() => setSourceKind('marketplace')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                  sourceKind === 'marketplace'
                    ? 'border-[#FF4E00] bg-[#FF4E00]/12 text-[#FF4E00]'
                    : 'border-[var(--wo-glass-border)] text-[var(--wo-text-secondary)]'
                }`}
              >
                Marketplace
              </button>
            </div>
          )}

          <Button
            onClick={handleExport}
            loading={downloading}
            leftIcon={<Download className="w-4 h-4" />}
            className="w-full"
          >
            {downloading ? t('pkg.export.exporting') : t('pkg.export.downloadBtn')}
          </Button>
        </GlassCard>

        {/* Weekly Auto-Backup */}
        <GlassCard className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#FF4E00] shrink-0" />
              <h3 className="text-sm font-bold text-[var(--wo-text-primary)]">
                {t('pkg.export.scheduleTitle')}
              </h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {lastStatus === 'FAILED' && (
                <Badge tone="danger">Xəta</Badge>
              )}
              <Badge tone={scheduleEnabled ? 'success' : 'neutral'}>
                {scheduleEnabled ? 'Aktiv' : 'Passiv'}
              </Badge>
            </div>
          </div>
          <p className="text-xs text-[var(--wo-text-muted)]">
            {t('pkg.export.scheduleDesc')}
          </p>

          <Switch
            checked={scheduleEnabled}
            disabled={savingSchedule}
            onChange={(checked) => persistSchedule(checked)}
            label={
              scheduleEnabled
                ? 'Həftəlik plan aktivdir'
                : 'Həftəlik planı aktivləşdir'
            }
          />

          <div className="flex flex-col gap-2.5 pt-1">
            <Select
              label={t('pkg.export.scheduleDay')}
              value={String(dayOfWeek)}
              onChange={(e) => setDayOfWeek(Number(e.target.value))}
              options={WEEKDAY_OPTIONS}
              className="min-h-[40px] text-xs px-3 py-2"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <Select
                label={t('pkg.export.scheduleHour')}
                value={String(runHour)}
                onChange={(e) => setRunHour(Number(e.target.value))}
                options={HOUR_OPTIONS}
                className="min-h-[40px] text-xs px-3 py-2"
              />
              <Select
                label={t('pkg.export.scheduleRetention')}
                value={String(retentionCount)}
                onChange={(e) => setRetentionCount(Number(e.target.value))}
                options={RETENTION_OPTIONS}
                className="min-h-[40px] text-xs px-3 py-2"
              />
            </div>
          </div>

          {(nextRunAt || lastRunAt || lastError) && (
            <div className="p-3 rounded-2xl glass-surface-subtle border border-[var(--wo-glass-border)] flex flex-col gap-1 text-[11px]">
              {nextRunAt && scheduleEnabled && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--wo-text-muted)]">
                    {t('pkg.export.scheduleNextRun')}
                  </span>
                  <span className="font-semibold text-[var(--wo-text-primary)] tabular-nums">
                    {new Date(nextRunAt).toLocaleString()}
                  </span>
                </div>
              )}
              {lastRunAt && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--wo-text-muted)]">
                    {t('pkg.export.scheduleLastRun')}
                  </span>
                  <span className="font-semibold text-[var(--wo-text-primary)] tabular-nums">
                    {new Date(lastRunAt).toLocaleString()}
                  </span>
                </div>
              )}
              {lastError && (
                <p className="text-red-500 font-medium break-words">
                  {lastError}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              loading={savingSchedule}
              onClick={() => persistSchedule(scheduleEnabled)}
              leftIcon={<Save className="w-3.5 h-3.5" />}
              className="flex-1"
            >
              {t('pkg.export.scheduleSaveBtn')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={runningBackupNow}
              onClick={handleRunBackupNow}
              leftIcon={<Play className="w-3.5 h-3.5" />}
              className="flex-1"
            >
              {runningBackupNow
                ? t('pkg.export.scheduleRunning')
                : t('pkg.export.scheduleRunNow')}
            </Button>
          </div>

          {recentArchives.length > 0 && (
            <div className="pt-2 border-t border-[var(--wo-glass-border)] flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[var(--wo-text-primary)]">
                  {t('pkg.export.scheduleRecentTitle')}
                </span>
                <Badge tone="brand">{recentArchives.length}</Badge>
              </div>
              <div className="flex flex-col gap-2">
                {recentArchives.slice(0, 3).map((arc) => (
                  <div
                    key={arc.id}
                    className="p-2.5 rounded-xl glass-surface-subtle border border-[var(--wo-glass-border)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-[var(--wo-text-primary)] truncate">
                        {arc.fileName}
                      </p>
                      <p className="text-[10px] text-[var(--wo-text-muted)]">
                        {formatFileSize(arc.sizeBytes)} ·{' '}
                        {new Date(arc.createdAt).toLocaleDateString()} ·{' '}
                        {arc.trigger === 'SCHEDULED' ? 'Avto' : 'Manual'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Yüklə ${arc.fileName}`}
                        onClick={() => handleArchiveDownload(arc)}
                        className="min-h-[32px] px-2"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Bərpa Et ${arc.fileName}`}
                        loading={restoringId === arc.id}
                        onClick={() => setRestoreConfirmTarget(arc)}
                        className="min-h-[32px] px-2"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </GlassCard>
      </div>

      <ConfirmDialog
        open={Boolean(restoreConfirmTarget)}
        onClose={() => setRestoreConfirmTarget(null)}
        onConfirm={handleConfirmArchiveRestore}
        loading={Boolean(restoringId)}
        title="Həftəlik Arxivdən Bərpa"
        description={
          restoreConfirmTarget
            ? `${restoreConfirmTarget.fileName} arxivi sayta bərpa ediləcək. Bərpa əvvəlində avtomatik 30 günlük geri alma (Rollback) nüsxəsi saxlanılacaq.`
            : ''
        }
        confirmLabel="Bərpa Et"
        cancelLabel="Ləğv et"
      />
    </div>
  );
}
