import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarClock,
  Download,
  History,
  Palette,
  RotateCcw,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmDialog,
  GlassCard,
  toast,
} from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import {
  deleteScheduledBackupById,
  downloadScheduledBackupFile,
  fetchAuditLogs,
  fetchBackupLogs,
  fetchBackups,
  fetchScheduledBackups,
  fetchThemeVersions,
  restoreScheduledBackupById,
  rollbackBackupById,
  rollbackThemeToVersion,
  type AuditLogItem,
  type BackupLogItem,
  type BackupSnapshotItem,
  type ScheduledBackupItem,
  type ThemeVersionItem,
} from '../services/packageApi';

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export interface BackupsAndVersionsPanelProps {
  refreshSignal: number;
}

export function BackupsAndVersionsPanel({
  refreshSignal,
}: BackupsAndVersionsPanelProps) {
  const { t } = useTranslation();
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());
  const websiteId = activeWebsite.id || `${activeOrg.id}-default-site`;

  const [versions, setVersions] = useState<ThemeVersionItem[]>([]);
  const [activeThemeVersionId, setActiveThemeVersionId] = useState<string | null>(null);
  const [backups, setBackups] = useState<BackupSnapshotItem[]>([]);
  const [scheduledArchives, setScheduledArchives] = useState<ScheduledBackupItem[]>([]);
  const [backupLogs, setBackupLogs] = useState<BackupLogItem[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<ScheduledBackupItem | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [verRes, bkpRes, schedRes, bkpLogRes, logRes] = await Promise.all([
        fetchThemeVersions(websiteId),
        fetchBackups(),
        fetchScheduledBackups(),
        fetchBackupLogs(),
        fetchAuditLogs(),
      ]);
      setVersions(verRes.versions);
      setActiveThemeVersionId(verRes.activeThemeVersionId);
      setBackups(bkpRes.backups);
      setScheduledArchives(schedRes.backups);
      setBackupLogs(bkpLogRes.logs);
      setLogs(logRes.logs);
    } catch {
      // ignore initial error
    }
  }, [websiteId]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshSignal, activeOrg.id, websiteId]);

  const handleThemeRollback = async (versionId: string) => {
    setBusyId(versionId);
    try {
      const res = await rollbackThemeToVersion(websiteId, versionId);
      toast(`Tema versiyası v${res.versionNumber} aktiv edildi`, 'success');
      await loadAll();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Tema bərpa edilə bilmədi',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleBackupRollback = async (backupId: string) => {
    setBusyId(backupId);
    try {
      await rollbackBackupById(backupId);
      toast('Ehtiyat nüsxəsi uğurla geri qaytarıldı', 'success');
      await loadAll();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Geri qaytarma uğursuz oldu',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleArchiveDownload = async (arc: ScheduledBackupItem) => {
    setBusyId(arc.id);
    try {
      const { fileName, blob } = await downloadScheduledBackupFile(arc.id);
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
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmArchiveRestore = async () => {
    if (!restoreTarget) return;
    setBusyId(restoreTarget.id);
    try {
      await restoreScheduledBackupById(restoreTarget.id);
      toast('Həftəlik arxivdən bərpa tamamlandı', 'success');
      setRestoreTarget(null);
      await loadAll();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Arxivdən bərpa uğursuz oldu',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleArchiveDelete = async (arc: ScheduledBackupItem) => {
    setBusyId(arc.id);
    try {
      await deleteScheduledBackupById(arc.id);
      toast('Ehtiyat arxivi silindi', 'success');
      await loadAll();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Arxiv silinə bilmədi',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Weekly Auto-Backup Archives */}
      <GlassCard>
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 className="text-base font-bold text-[var(--wo-text-primary)] flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-[#FF4E00]" />
            {t('pkg.versions.weeklyArchivesTitle')}
          </h2>
          <Badge tone="brand">{scheduledArchives.length} arxiv</Badge>
        </div>

        {scheduledArchives.length === 0 ? (
          <p className="text-xs text-[var(--wo-text-muted)]">
            Hələ həftəlik avtomatik arxiv yaradılmayıb. "İxrac (.weblive)" bölməsindən
            planı aktivləşdirə və ya "İndi Arxiv Yarat" düyməsi ilə anlıq nüsxə ala bilərsiniz.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {scheduledArchives.map((arc) => (
              <div
                key={arc.id}
                className="p-3.5 rounded-2xl glass-surface-subtle border border-[var(--wo-glass-border)] flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-[var(--wo-text-primary)] truncate">
                        {arc.fileName}
                      </span>
                      <Badge tone={arc.trigger === 'SCHEDULED' ? 'brand' : 'neutral'}>
                        {arc.trigger === 'SCHEDULED' ? 'Avtomatik' : 'Manual'}
                      </Badge>
                      <Badge tone={arc.status === 'RESTORED' ? 'success' : 'neutral'}>
                        {arc.status}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-[var(--wo-text-muted)] mt-1">
                      {formatFileSize(arc.sizeBytes)} · {arc.signed ? 'Ed25519 İmzalı' : 'İmzasız'} ·{' '}
                      {new Date(arc.createdAt).toLocaleString()}
                    </p>
                    <p className="text-[10px] text-[var(--wo-text-muted)] mt-0.5 truncate">
                      {arc.createdBy} · {arc.sections.join(', ')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 flex-wrap">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyId === arc.id}
                    onClick={() => handleArchiveDownload(arc)}
                    leftIcon={<Download className="w-3.5 h-3.5" />}
                  >
                    {t('pkg.versions.downloadArchive')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busyId === arc.id}
                    onClick={() => setRestoreTarget(arc)}
                    leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  >
                    {t('pkg.versions.restoreArchive')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyId === arc.id}
                    aria-label={`${t('pkg.versions.deleteArchive')} ${arc.fileName}`}
                    onClick={() => handleArchiveDelete(arc)}
                    leftIcon={<Trash2 className="w-3.5 h-3.5 text-red-500" />}
                  >
                    {t('pkg.versions.deleteArchive')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {backupLogs.length > 0 && (
          <div className="mt-4 pt-4 border-t border-[var(--wo-glass-border)]">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="text-xs font-bold text-[var(--wo-text-primary)]">
                BackupLog Tarixçəsi (Cron: 0 3 * * 0 · Bazar 03:00)
              </span>
              <Badge tone="neutral">{backupLogs.length} qeyd</Badge>
            </div>
            <div className="flex flex-col gap-2 max-h-44 overflow-y-auto pr-1">
              {backupLogs.slice(0, 10).map((bl) => (
                <div
                  key={bl.id}
                  className="px-3 py-2 rounded-xl glass-surface-subtle border border-[var(--wo-glass-border)] flex items-center justify-between gap-3 text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-[var(--wo-text-primary)] truncate block">
                      {bl.fileName}
                    </span>
                    <span className="text-[10px] text-[var(--wo-text-muted)]">
                      {bl.trigger} · {formatFileSize(bl.sizeBytes)} ·{' '}
                      {new Date(bl.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <Badge tone={bl.status === 'SUCCESS' ? 'success' : 'danger'}>
                    {bl.status}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        )}
      </GlassCard>

      {/* ThemeVersion SSOT History */}
      <GlassCard>
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 className="text-base font-bold text-[var(--wo-text-primary)] flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#FF4E00]" />
            {t('pkg.versions.themeHistory')}
          </h2>
          <Badge tone="brand">{versions.length} versiya</Badge>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {versions.map((ver) => {
            const isActive =
              ver.id === activeThemeVersionId || ver.status === 'PUBLISHED';
            return (
              <div
                key={ver.id}
                className="p-4 rounded-2xl glass-surface-subtle border border-[var(--wo-glass-border)] flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[var(--wo-text-primary)]">
                        v{ver.versionNumber} · {ver.name}
                      </span>
                      <Badge tone={isActive ? 'success' : 'neutral'}>
                        {ver.status}
                      </Badge>
                      <Badge tone="brand">{ver.source}</Badge>
                    </div>
                    <p className="text-[11px] text-[var(--wo-text-muted)] mt-1">
                      {ver.createdBy} · {new Date(ver.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      className="w-4 h-4 rounded-full border border-white/20"
                      style={{ backgroundColor: ver.tokens.colors.primary }}
                      title={ver.tokens.colors.primary}
                    />
                    <span
                      className="w-4 h-4 rounded-full border border-white/20"
                      style={{ backgroundColor: ver.tokens.colors.background }}
                      title={ver.tokens.colors.background}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--wo-text-muted)]">
                    Şrift: {ver.tokens.typography.fontFamily} · Radius: {ver.tokens.radius.lg}
                  </span>
                  {!isActive && (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busyId === ver.id}
                      onClick={() => handleThemeRollback(ver.id)}
                      leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                    >
                      {t('pkg.versions.restoreVersion')}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </GlassCard>

      {/* 30-day ImportBackups + Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GlassCard>
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-bold text-[var(--wo-text-primary)] flex items-center gap-2">
              <History className="w-4 h-4 text-[#FF4E00]" />
              {t('pkg.versions.backupsTitle')}
            </h2>
            <Badge tone="neutral">{backups.length}</Badge>
          </div>
          {backups.length === 0 ? (
            <p className="text-xs text-[var(--wo-text-muted)]">
              Hələ idxal ehtiyat nüsxəsi yaradılmayıb. İlk idxal zamanı avtomatik
              30 günlük snapshot saxlanılacaq.
            </p>
          ) : (
            <div className="flex flex-col gap-2.5 max-h-72 overflow-y-auto pr-1">
              {backups.map((b) => (
                <div
                  key={b.id}
                  className="p-3 rounded-2xl glass-surface-subtle border border-[var(--wo-glass-border)] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--wo-text-primary)] truncate">
                        {b.packageName}
                      </span>
                      <Badge tone={b.status === 'RESTORED' ? 'success' : 'brand'}>
                        {b.status}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-[var(--wo-text-muted)] mt-0.5">
                      {new Date(b.createdAt).toLocaleString()} · {b.sections.join(', ')}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busyId === b.id}
                    onClick={() => handleBackupRollback(b.id)}
                    leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  >
                    {t('pkg.versions.restoreBackup')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-bold text-[var(--wo-text-primary)] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#FF4E00]" />
              {t('pkg.versions.auditTitle')}
            </h2>
            <Badge tone="neutral">{logs.length}</Badge>
          </div>
          {logs.length === 0 ? (
            <p className="text-xs text-[var(--wo-text-muted)]">
              İxrac və idxal əməliyyatları burada dəyişməz şəkildə qeyd olunur.
            </p>
          ) : (
            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
              {logs.map((l) => (
                <div
                  key={l.id}
                  className="p-3 rounded-2xl glass-surface-subtle border border-[var(--wo-glass-border)] text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--wo-text-primary)]">
                      {l.action} · {l.actorName}
                    </span>
                    <Badge tone={l.result === 'SUCCESS' ? 'success' : 'danger'}>
                      {l.result}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-[var(--wo-text-secondary)] mt-1 break-words">
                    {l.details}
                  </p>
                  <span className="text-[10px] text-[var(--wo-text-muted)] block mt-1">
                    {new Date(l.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleConfirmArchiveRestore}
        loading={Boolean(busyId)}
        title="Həftəlik Arxivdən Bərpa"
        description={
          restoreTarget
            ? `${restoreTarget.fileName} arxivi sayta bərpa ediləcək. Bərpa əvvəlində avtomatik 30 günlük geri alma (Rollback) nüsxəsi saxlanılacaq.`
            : ''
        }
        confirmLabel="Bərpa Et"
        cancelLabel="Ləğv et"
      />
    </div>
  );
}
