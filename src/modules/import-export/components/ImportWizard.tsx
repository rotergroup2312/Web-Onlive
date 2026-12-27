import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  FileCheck2,
  FileDown,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  FileUploader,
  GlassCard,
  Input,
  Select,
  Stepper,
  toast,
} from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import type {
  ConflictStrategy,
  PackageSection,
  SignatureStatus,
} from '../../../lib/package-schema/types';
import {
  analyzePackageFile,
  fetchImportJobStatus,
  fetchImportPreview,
  rollbackBackupById,
  startImportApply,
  type AnalyzePackageResponse,
  type ImportJobStatusResponse,
  type PreviewDiffResponse,
} from '../services/packageApi';

export interface ImportWizardProps {
  onApplied?: () => void;
}

function SignatureBadge({ status }: { status: SignatureStatus }) {
  const { t } = useTranslation();
  if (status === 'VALID') {
    return (
      <Badge tone="success">
        <ShieldCheck className="w-3.5 h-3.5 mr-1" />
        {t('pkg.import.signatureValid')}
      </Badge>
    );
  }
  if (status === 'UNSIGNED') {
    return (
      <Badge tone="warning">
        <AlertTriangle className="w-3.5 h-3.5 mr-1" />
        {t('pkg.import.signatureUnsigned')}
      </Badge>
    );
  }
  return (
    <Badge tone="danger">
      <ShieldAlert className="w-3.5 h-3.5 mr-1" />
      {t('pkg.import.signatureInvalid')}
    </Badge>
  );
}

export function ImportWizard({ onApplied }: ImportWizardProps) {
  const { t } = useTranslation();
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());

  const [step, setStep] = useState(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AnalyzePackageResponse | null>(null);
  const [selectedSections, setSelectedSections] = useState<PackageSection[]>([]);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [preview, setPreview] = useState<PreviewDiffResponse | null>(null);
  const [strategy, setStrategy] = useState<ConflictStrategy>('merge');
  const [clearMissing, setClearMissing] = useState(false);
  const [confirmOrgName, setConfirmOrgName] = useState('');

  const [applying, setApplying] = useState(false);
  const [jobState, setJobState] = useState<ImportJobStatusResponse | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  const resetWizard = () => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setStep(0);
    setSelectedFile(null);
    setAnalysis(null);
    setPreview(null);
    setSelectedSections([]);
    setClearMissing(false);
    setConfirmOrgName('');
    setJobState(null);
    setApplying(false);
  };

  const handleAnalyze = async (fileOverride?: File) => {
    const fileToAnalyze = fileOverride ?? selectedFile;
    if (!fileToAnalyze) {
      toast('Əvvəlcə .weblive, .sitex və ya .json faylı seçin', 'warning');
      return;
    }
    setAnalyzing(true);
    try {
      const res = await analyzePackageFile(fileToAnalyze);
      setAnalysis(res);
      setSelectedSections(res.sections);
      toast('Paket uğurla analiz edildi (DB dəyişdirilmədi)', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Paket analizi uğursuz oldu',
        'error'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleUploadSampleLegacyJson = async () => {
    const sampleLegacy = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      siteName: activeWebsite.name,
      organizationName: activeOrg.name,
      theme: {
        id: 'modern',
        name: 'Legacy v1 Migrated Theme',
        accentColor: '#FF4E00',
        backgroundColor: '#161311',
        fontFamily: 'Comfortaa',
        radius: '20px',
      },
      blocks: [
        {
          id: 'legacy-hero-1',
          type: 'hero',
          order: 0,
          props: {
            heading: `${activeOrg.name} — Legacy v1.0 Köçürüldü`,
            subheading: 'v1.0 → v1.1 → v2.0 zənciri ilə təhlükəsiz yüksəldildi.',
            ctaLabel: 'Daha ətraflı',
          },
        },
      ],
      splash: {
        enabled: true,
        durationMs: 700,
        headline: activeOrg.name,
      },
      menu: [
        {
          id: 'legacy-m1',
          title: 'Xüsusi Legacy Qəhvə',
          category: 'İçkilər',
          description: 'Legacy JSON formatından miqrasiya edilmiş mövqe',
          price: 9.5,
        },
      ],
    };
    const file = new File(
      [JSON.stringify(sampleLegacy, null, 2)],
      'legacy-backup-v1.json',
      { type: 'application/json' }
    );
    setSelectedFile(file);
    await handleAnalyze(file);
  };

  const handleGoPreview = async () => {
    if (!analysis) return;
    setPreviewLoading(true);
    try {
      const res = await fetchImportPreview({
        analysisId: analysis.analysisId,
        sections: selectedSections,
      });
      setPreview(res);
      setStep(1);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Önizleme yüklənə bilmədi',
        'error'
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleApply = async () => {
    if (!analysis) return;
    if (clearMissing && confirmOrgName.trim() !== activeOrg.name.trim()) {
      toast(
        `Dağıdıcı təmizləmə üçün "${activeOrg.name}" adını dəqiq daxil edin`,
        'warning'
      );
      return;
    }

    setApplying(true);
    setStep(2);

    try {
      const { jobId } = await startImportApply({
        analysisId: analysis.analysisId,
        strategy,
        clearMissing,
        sections: selectedSections,
      });

      const pollOnce = async (): Promise<boolean> => {
        const status = await fetchImportJobStatus(jobId);
        setJobState(status);
        if (status.status === 'COMPLETED' || status.status === 'FAILED') {
          if (pollTimerRef.current) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          setApplying(false);
          if (status.status === 'COMPLETED') {
            toast('İdxal əməliyyatı uğurla tamamlandı', 'success');
            onApplied?.();
          } else {
            toast(status.errorMessage || 'İdxal xətası baş verdi', 'error');
          }
          return true;
        }
        return false;
      };

      const done = await pollOnce();
      if (!done) {
        pollTimerRef.current = window.setInterval(() => {
          pollOnce().catch(() => {
            // ignore transient poll errors
          });
        }, 300);
      }
    } catch (err) {
      setApplying(false);
      toast(
        err instanceof Error ? err.message : 'İdxal başladıla bilmədi',
        'error'
      );
    }
  };

  const handleRollbackAfterApply = async () => {
    const backupId = jobState?.backupId || jobState?.result?.backupId;
    if (!backupId) return;
    setRollingBack(true);
    try {
      await rollbackBackupById(backupId);
      toast('Bütün dəyişikliklər ehtiyat nüsxəyə geri qaytarıldı', 'success');
      onApplied?.();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Geri alma uğursuz oldu',
        'error'
      );
    } finally {
      setRollingBack(false);
    }
  };

  const handleDownloadReport = () => {
    if (!jobState?.result) return;
    const blob = new Blob([JSON.stringify(jobState.result, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `import-report-${jobState.jobId}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-5">
      <GlassCard padding="sm">
        <Stepper
          currentStepIndex={step}
          steps={[
            { id: 'analyze', label: t('pkg.import.stepAnalyze') },
            { id: 'preview', label: t('pkg.import.stepPreview') },
            { id: 'apply', label: t('pkg.import.stepApply') },
          ]}
        />
      </GlassCard>

      {/* STAGE A: ANALYZE (Read-only, zero DB mutation) */}
      {step === 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GlassCard className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--wo-text-primary)] flex items-center gap-2">
                <Upload className="w-4 h-4 text-[#FF4E00]" />
                {t('pkg.import.stepAnalyze')}
              </h2>
              <Badge tone="neutral">.weblive · .sitex · .json</Badge>
            </div>

            <FileUploader
              accept=".weblive,.sitex,.json"
              hint={t('pkg.import.uploadHint')}
              onFilesChange={(files) => {
                setSelectedFile(files[0] ?? null);
                setAnalysis(null);
                setPreview(null);
              }}
            />

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                onClick={() => handleAnalyze()}
                loading={analyzing}
                disabled={!selectedFile}
                leftIcon={<FileCheck2 className="w-4 h-4" />}
              >
                {analyzing ? t('pkg.import.analyzing') : t('pkg.import.analyzeBtn')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleUploadSampleLegacyJson}
                disabled={analyzing}
              >
                Legacy v1.0 Nümunə JSON Test Et
              </Button>
            </div>
          </GlassCard>

          <GlassCard className="flex flex-col gap-4">
            <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
              Analiz Nəticəsi (DB-yə yazılmayıb)
            </h2>
            {!analysis ? (
              <div className="p-6 rounded-2xl glass-surface-subtle text-center text-xs text-[var(--wo-text-muted)]">
                Paketi yükləyib analiz etdikdən sonra imza statusu, format miqrasiyası,
                bölmə sayları və xəbərdarlıqlar burada göstəriləcək.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SignatureBadge status={analysis.signatureStatus} />
                  <Badge tone="brand">
                    v{analysis.migratedFrom} → v{analysis.formatVersion}
                  </Badge>
                </div>

                <div className="p-3 rounded-2xl glass-surface-subtle text-xs flex flex-col gap-1.5">
                  <div className="flex justify-between">
                    <span className="text-[var(--wo-text-muted)]">Fayl</span>
                    <span className="font-semibold text-[var(--wo-text-primary)] truncate max-w-[220px]">
                      {analysis.fileName}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--wo-text-muted)]">Əhatə dairəsi</span>
                    <span className="font-semibold text-[var(--wo-text-primary)]">
                      {analysis.packageScope} ({analysis.sourceKind})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--wo-text-muted)]">Media faylları</span>
                    <span className="font-semibold text-[var(--wo-text-primary)]">
                      {analysis.assetCount} ədəd
                    </span>
                  </div>
                </div>

                <div>
                  <p className="text-xs font-bold text-[var(--wo-text-secondary)] mb-2">
                    Daxil olan bölmələr (idxal ediləcəkləri seçin)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {analysis.sections.map((sec) => {
                      const active = selectedSections.includes(sec);
                      return (
                        <div
                          key={sec}
                          className="flex items-center justify-between px-3 py-1.5 rounded-xl glass-surface-subtle"
                        >
                          <Checkbox
                            checked={active}
                            onChange={() =>
                              setSelectedSections((prev) =>
                                prev.includes(sec)
                                  ? prev.length > 1
                                    ? prev.filter((s) => s !== sec)
                                    : prev
                                  : [...prev, sec]
                              )
                            }
                            label={t(`pkg.sections.${sec}`)}
                          />
                          <Badge tone="neutral">
                            {analysis.recordCounts[sec] ?? 0}
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {analysis.warnings.length > 0 && (
                  <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex flex-col gap-1">
                    <span className="text-xs font-bold text-amber-500 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Xəbərdarlıqlar ({analysis.warnings.length})
                    </span>
                    {analysis.warnings.slice(0, 5).map((w, idx) => (
                      <span key={idx} className="text-[11px] text-[var(--wo-text-secondary)]">
                        • [{w.section}] {w.message}
                      </span>
                    ))}
                  </div>
                )}

                <Button
                  onClick={handleGoPreview}
                  loading={previewLoading}
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Önizleme və Diff-ə Keç
                </Button>
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* STAGE B: PREVIEW / DIFF + SANDBOX IFRAME + CONFLICT STRATEGY */}
      {step === 1 && preview && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <GlassCard className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--wo-text-primary)] flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#FF4E00]" />
                {t('pkg.import.sandboxTitle')}
              </h2>
              <Badge tone="neutral">sandbox=&quot;&quot; (Zero JS)</Badge>
            </div>

            <iframe
              sandbox=""
              title={t('pkg.import.sandboxTitle')}
              srcDoc={preview.previewHtml}
              className="w-full h-[380px] rounded-2xl border border-[var(--wo-glass-border)] bg-[#161311]"
            />
          </GlassCard>

          <GlassCard className="flex flex-col gap-4">
            <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
              Məlumat Fərqləri (Diff) və Çakışma Qaydaları
            </h2>

            <div className="flex flex-col gap-2 max-h-56 overflow-y-auto pr-1">
              {preview.diffs.map((diff) => (
                <div
                  key={diff.section}
                  className="p-3 rounded-2xl glass-surface-subtle border border-[var(--wo-glass-border)] flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--wo-text-primary)]">
                      {t(`pkg.sections.${diff.section}`)}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="success">+{diff.added} yeni</Badge>
                      <Badge tone="brand">~{diff.updated} yenilənəcək</Badge>
                      <Badge tone="neutral">={diff.unchanged} eyni</Badge>
                      {diff.deleted > 0 && (
                        <Badge tone="warning">-{diff.deleted} fərqli</Badge>
                      )}
                    </div>
                  </div>
                  {diff.conflicts.length > 0 && (
                    <p className="text-[11px] text-[var(--wo-text-muted)]">
                      Çakışma nümunəsi:{' '}
                      {diff.conflicts
                        .slice(0, 2)
                        .map((c) => `${c.existingName} → ${c.incomingName}`)
                        .join(', ')}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <Select
              label={t('pkg.import.conflictStrategy')}
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as ConflictStrategy)}
              options={[
                { value: 'merge', label: t('pkg.import.strategyMerge') },
                { value: 'overwrite', label: t('pkg.import.strategyOverwrite') },
                { value: 'skip', label: t('pkg.import.strategySkip') },
                { value: 'rename', label: t('pkg.import.strategyRename') },
              ]}
            />

            <div className="p-3.5 rounded-2xl border border-red-500/25 bg-red-500/5 flex flex-col gap-2.5">
              <Checkbox
                checked={clearMissing}
                onChange={(e) => setClearMissing(e.target.checked)}
                label={t('pkg.import.clearMissing')}
              />
              {clearMissing && (
                <Input
                  label={`${t('pkg.import.confirmOrgLabel')}: "${activeOrg.name}"`}
                  placeholder={activeOrg.name}
                  value={confirmOrgName}
                  onChange={(e) => setConfirmOrgName(e.target.value)}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <Button variant="secondary" onClick={() => setStep(0)}>
                Geri qayıt
              </Button>
              <Button
                onClick={handleApply}
                disabled={
                  clearMissing && confirmOrgName.trim() !== activeOrg.name.trim()
                }
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                {t('pkg.import.applyBtn')}
              </Button>
            </div>
          </GlassCard>
        </div>
      )}

      {/* STAGE C: TRANSACTIONAL JOB PROGRESS + RESULT + ROLLBACK */}
      {step === 2 && (
        <GlassCard className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">
                {jobState?.status === 'COMPLETED'
                  ? 'İdxal Tamamlandı'
                  : jobState?.status === 'FAILED'
                    ? 'İdxal Xətası (DB Geri Qaytarıldı)'
                    : 'İdxal İcra Edilir...'}
              </h2>
              <p className="text-xs text-[var(--wo-text-muted)] mt-0.5">
                Avtomatik 30 günlük ehtiyat nüsxə və Prisma atomik əməliyyatı
              </p>
            </div>
            <Badge
              tone={
                jobState?.status === 'COMPLETED'
                  ? 'success'
                  : jobState?.status === 'FAILED'
                    ? 'danger'
                    : 'brand'
              }
            >
              {jobState?.progress ?? 15}% · {jobState?.currentStep ?? 'queued'}
            </Badge>
          </div>

          <div
            role="progressbar"
            aria-valuenow={jobState?.progress ?? 15}
            aria-valuemin={0}
            aria-valuemax={100}
            className="w-full h-3 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden"
          >
            <div
              className="h-full bg-[#FF4E00] transition-all duration-300"
              style={{ width: `${jobState?.progress ?? 15}%` }}
            />
          </div>

          {jobState?.errorMessage && (
            <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-400">
              {jobState.errorMessage}
            </div>
          )}

          {Array.isArray(jobState?.result?.sectionResults) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {jobState.result.sectionResults.map((res) => (
                <div
                  key={res.section}
                  className="p-3.5 rounded-2xl glass-surface-subtle border border-[var(--wo-glass-border)] flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--wo-text-primary)]">
                      {t(`pkg.sections.${res.section}`)}
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <Badge tone="success">+{res.created} əlavə</Badge>
                    <Badge tone="brand">~{res.updated} yeniləndi</Badge>
                    <Badge tone="neutral">={res.skipped} keçildi</Badge>
                    {res.deleted > 0 && (
                      <Badge tone="warning">-{res.deleted} silindi</Badge>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--wo-glass-border)]">
            <div className="flex flex-wrap items-center gap-2.5">
              {(jobState?.backupId || jobState?.result?.backupId) && (
                <Button
                  variant="danger"
                  onClick={handleRollbackAfterApply}
                  loading={rollingBack}
                  leftIcon={<RotateCcw className="w-4 h-4" />}
                >
                  {t('pkg.import.rollbackBtn')}
                </Button>
              )}
              {jobState?.result && (
                <Button
                  variant="secondary"
                  onClick={handleDownloadReport}
                  leftIcon={<FileDown className="w-4 h-4" />}
                >
                  {t('pkg.import.downloadReport')}
                </Button>
              )}
            </div>

            <Button
              variant="secondary"
              disabled={applying}
              onClick={resetWizard}
            >
              {t('pkg.import.resetWizard')}
            </Button>
          </div>
        </GlassCard>
      )}
    </div>
  );
}
