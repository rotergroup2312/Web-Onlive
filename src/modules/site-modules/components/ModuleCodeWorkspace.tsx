import { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { html as htmlLang } from '@codemirror/lang-html';
import { css as cssLang } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { linter, type Diagnostic } from '@codemirror/lint';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Eye,
  FileArchive,
  FileCode2,
  History,
  Loader2,
  RotateCcw,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { Badge, Button, toast } from '../../../components/ui';
import { cn } from '../../../lib/utils/cn';
import { formatDateAz } from '../../../lib/utils/format';
import type {
  ModuleCodeTab,
  ModuleInputMode,
  ModuleZipFileMeta,
  SiteModuleVersionItem,
  TsCompileDiagnostic,
} from '../types';
import {
  MODULE_CODE_LIMITS,
  validateJsSyntaxBasic,
} from '../services/moduleSandbox';
import {
  compileModuleTypeScriptApi,
  uploadModuleZipApi,
} from '../services/siteModulesApi';
import { ModuleSandboxPreview } from './ModuleSandboxPreview';

export interface ModuleCodeDraftState {
  inputMode: ModuleInputMode;
  htmlCode: string;
  cssCode: string;
  jsCode: string;
  tsCode: string;
  compiledJs: string;
  entryPath: string | null;
  zipFiles: ModuleZipFileMeta[];
}

export interface ModuleCodeWorkspaceProps {
  moduleId?: string;
  title: string;
  subtitle: string;
  draft: ModuleCodeDraftState;
  onChange: (next: ModuleCodeDraftState) => void;
  themeResolved: 'dark' | 'light';
  canWriteCode: boolean;
  versions?: SiteModuleVersionItem[];
  versionsLoading?: boolean;
  rollingBackVersionId?: string | null;
  onRollbackVersion?: (versionId: string) => Promise<void>;
  onTsStatusChange?: (status: { compiling: boolean; errors: TsCompileDiagnostic[] }) => void;
}

const STARTER_HTML = `<section class="wo-mod-card" id="woModRoot">
  <span class="wo-mod-pill">Aktiv Modul</span>
  <h3>Canlı Modul Vidceti</h3>
  <p>Bu modul təcrid olunmuş sandbox daxilində işləyir.</p>
  <button type="button" id="woModBtn">Test Et</button>
</section>`;

const STARTER_CSS = `.wo-mod-card {
  margin: 16px;
  padding: 24px;
  border-radius: 18px;
  background: linear-gradient(145deg, rgba(255,78,0,0.16), rgba(255,255,255,0.04));
  border: 1px solid rgba(255,78,0,0.35);
}
.wo-mod-pill {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  color: #FF4E00;
  margin-bottom: 8px;
}
.wo-mod-card h3 { margin: 0 0 6px; font-size: 18px; }
.wo-mod-card p { margin: 0 0 14px; font-size: 13px; opacity: 0.8; }
#woModBtn {
  border: 0;
  padding: 10px 18px;
  border-radius: 12px;
  background: #FF4E00;
  color: #fff;
  font-weight: 700;
  cursor: pointer;
}`;

const STARTER_TS = `const btn = document.getElementById('woModBtn') as HTMLButtonElement | null;
let count: number = 0;
if (btn) {
  btn.addEventListener('click', (): void => {
    count += 1;
    btn.textContent = \`Klikləndi (\${count})\`;
  });
}`;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ModuleCodeWorkspace({
  moduleId,
  title,
  subtitle,
  draft,
  onChange,
  themeResolved,
  canWriteCode,
  versions = [],
  versionsLoading = false,
  rollingBackVersionId = null,
  onRollbackVersion,
  onTsStatusChange,
}: ModuleCodeWorkspaceProps) {
  const [activeLang, setActiveLang] = useState<ModuleCodeTab>('html');
  const [showPreview, setShowPreview] = useState(true);
  const [showVersions, setShowVersions] = useState(false);

  const [tsCompiling, setTsCompiling] = useState(false);
  const [tsErrors, setTsErrors] = useState<TsCompileDiagnostic[]>([]);
  const [zipUploading, setZipUploading] = useState(false);
  const [zipError, setZipError] = useState('');
  const [zipDragging, setZipDragging] = useState(false);

  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const jsSyntaxError = useMemo(
    () => validateJsSyntaxBasic(draft.jsCode),
    [draft.jsCode]
  );

  // Debounced server-side TypeScript compilation via esbuild
  useEffect(() => {
    if (draft.inputMode !== 'editor') return;
    if (!draft.tsCode.trim()) {
      setTsErrors([]);
      setTsCompiling(false);
      onTsStatusChange?.({ compiling: false, errors: [] });
      if (draftRef.current.compiledJs) {
        onChange({ ...draftRef.current, compiledJs: '' });
      }
      return;
    }

    let cancelled = false;
    setTsCompiling(true);
    onTsStatusChange?.({ compiling: true, errors: [] });

    const timer = setTimeout(async () => {
      try {
        const res = await compileModuleTypeScriptApi(draft.tsCode);
        if (cancelled) return;
        setTsErrors(res.errors);
        setTsCompiling(false);
        onTsStatusChange?.({ compiling: false, errors: res.errors });
        if (res.ok && res.compiledJs !== draftRef.current.compiledJs) {
          onChange({ ...draftRef.current, compiledJs: res.compiledJs });
        } else if (!res.ok && draftRef.current.compiledJs) {
          onChange({ ...draftRef.current, compiledJs: '' });
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'TypeScript xətası';
        const fallbackErrors = [{ line: 1, column: 1, text: msg }];
        setTsErrors(fallbackErrors);
        setTsCompiling(false);
        onTsStatusChange?.({ compiling: false, errors: fallbackErrors });
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [draft.tsCode, draft.inputMode]);

  const activeValue =
    activeLang === 'html'
      ? draft.htmlCode
      : activeLang === 'css'
      ? draft.cssCode
      : activeLang === 'js'
      ? draft.jsCode
      : draft.tsCode;

  const setActiveValue = (val: string) => {
    if (!canWriteCode) return;
    if (activeLang === 'html') onChange({ ...draft, htmlCode: val });
    else if (activeLang === 'css') onChange({ ...draft, cssCode: val });
    else if (activeLang === 'js') onChange({ ...draft, jsCode: val });
    else onChange({ ...draft, tsCode: val });
  };

  const cmExtensions = useMemo(() => {
    if (activeLang === 'html') return [htmlLang()];
    if (activeLang === 'css') return [cssLang()];
    if (activeLang === 'js') {
      const jsLinter = linter((view): Diagnostic[] => {
        const err = validateJsSyntaxBasic(view.state.doc.toString());
        if (!err) return [];
        return [
          {
            from: 0,
            to: Math.min(view.state.doc.length, 1),
            severity: 'error',
            message: err,
          },
        ];
      });
      return [javascript(), jsLinter];
    }

    const tsLinter = linter((view): Diagnostic[] => {
      if (tsErrors.length === 0) return [];
      const doc = view.state.doc;
      return tsErrors.map((e) => {
        const lineNum = Math.max(1, Math.min(doc.lines, e.line));
        const lineInfo = doc.line(lineNum);
        const from = Math.min(lineInfo.to, lineInfo.from + Math.max(0, e.column - 1));
        const to = Math.min(lineInfo.to, from + 1);
        return {
          from,
          to: Math.max(from, to),
          severity: 'error',
          message: e.text,
        };
      });
    });
    return [javascript({ typescript: true }), tsLinter];
  }, [activeLang, tsErrors]);

  const handleZipSelect = async (file: File | undefined) => {
    if (!file || !canWriteCode) return;
    setZipError('');
    setZipUploading(true);
    try {
      const result = await uploadModuleZipApi(file);
      onChange({
        ...draft,
        inputMode: 'zip',
        htmlCode: result.htmlCode,
        cssCode: result.cssCode,
        jsCode: result.jsCode,
        tsCode: result.tsCode,
        compiledJs: result.compiledJs,
        entryPath: result.entryPath,
        zipFiles: result.files,
      });
      toast(`ZIP arxivi uğurla yükləndi (${result.files.length} fayl)`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ZIP yüklənə bilmədi';
      setZipError(msg);
      toast(msg, 'error');
    } finally {
      setZipUploading(false);
    }
  };

  const previewDraft = useMemo(
    () => ({
      moduleId: moduleId || 'new-module-preview',
      title: title || 'Yeni Modul',
      subtitle: subtitle || 'Canlı modul önbaxışı',
      inputMode: draft.inputMode,
      htmlCode: draft.htmlCode,
      cssCode: draft.cssCode,
      jsCode: draft.jsCode,
      tsCode: draft.tsCode,
      compiledJs: draft.compiledJs,
    }),
    [moduleId, title, subtitle, draft]
  );

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[var(--wo-glass-border)] p-4 bg-[var(--wo-surface-subtle)]">
      {/* Section Header & Mode Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-[#FF4E00]" />
          <span className="text-sm font-bold text-[var(--wo-text-primary)]">
            Modul kodu
          </span>
          <Badge tone="neutral">İstəyə bağlı</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl border border-[var(--wo-glass-border)] bg-black/15">
            <button
              type="button"
              onClick={() => onChange({ ...draft, inputMode: 'editor' })}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                draft.inputMode === 'editor'
                  ? 'bg-[#FF4E00] text-white'
                  : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
              )}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              Redaktorda yaz
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...draft, inputMode: 'zip' })}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                draft.inputMode === 'zip'
                  ? 'bg-[#FF4E00] text-white'
                  : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
              )}
            >
              <FileArchive className="w-3.5 h-3.5" />
              ZIP yüklə
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className={cn(
              'px-2.5 py-1.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer transition-colors',
              showPreview
                ? 'border-[#FF4E00] bg-[#FF4E00]/12 text-[#FF4E00]'
                : 'border-[var(--wo-glass-border)] text-[var(--wo-text-secondary)]'
            )}
          >
            <Eye className="w-3.5 h-3.5" />
            Önbaxış
          </button>

          {moduleId && (
            <button
              type="button"
              onClick={() => setShowVersions((p) => !p)}
              className={cn(
                'px-2.5 py-1.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer transition-colors',
                showVersions
                  ? 'border-[#FF4E00] bg-[#FF4E00]/12 text-[#FF4E00]'
                  : 'border-[var(--wo-glass-border)] text-[var(--wo-text-secondary)]'
              )}
            >
              <History className="w-3.5 h-3.5" />
              Versiya tarixçəsi ({versions.length})
            </button>
          )}
        </div>
      </div>

      {!canWriteCode && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Yalnız SuperAdmin və kod yazma icazəsi olan rollar modul kodunu redaktə edə və ya ZIP yükləyə bilər.
          </span>
        </div>
      )}

      {draft.inputMode === 'editor' ? (
        <div className="flex flex-col gap-2.5">
          {/* Language Tabs + Status Badges */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex gap-1 p-1 rounded-xl border border-[var(--wo-glass-border)] bg-black/15">
              {(
                [
                  { id: 'html', label: 'HTML', has: Boolean(draft.htmlCode.trim()) },
                  { id: 'css', label: 'CSS', has: Boolean(draft.cssCode.trim()) },
                  { id: 'js', label: 'JavaScript', has: Boolean(draft.jsCode.trim()) },
                  { id: 'ts', label: 'TypeScript', has: Boolean(draft.tsCode.trim()) },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveLang(tab.id)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                    activeLang === tab.id
                      ? 'bg-[#FF4E00] text-white'
                      : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.has && (
                    <span
                      className={cn(
                        'w-1.5 h-1.5 rounded-full',
                        activeLang === tab.id ? 'bg-white' : 'bg-[#FF4E00]'
                      )}
                    />
                  )}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canWriteCode &&
                !draft.htmlCode.trim() &&
                !draft.cssCode.trim() &&
                !draft.jsCode.trim() &&
                !draft.tsCode.trim() && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...draft,
                        htmlCode: STARTER_HTML,
                        cssCode: STARTER_CSS,
                        tsCode: STARTER_TS,
                      })
                    }
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-[var(--wo-glass-border)] hover:border-[#FF4E00] text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-[#FF4E00]" />
                    Nümunə kod yüklə
                  </button>
                )}

              {draft.jsCode.trim() && (
                <span
                  className={cn(
                    'px-2 py-0.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1',
                    jsSyntaxError
                      ? 'bg-red-500/15 text-red-400'
                      : 'bg-emerald-500/15 text-emerald-400'
                  )}
                >
                  {jsSyntaxError ? (
                    <>
                      <AlertTriangle className="w-3 h-3" />
                      JS Sintaksis Xətası
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3 h-3" />
                      JS OK
                    </>
                  )}
                </span>
              )}

              {draft.tsCode.trim() && (
                <span
                  className={cn(
                    'px-2 py-0.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1',
                    tsCompiling
                      ? 'bg-white/10 text-[var(--wo-text-muted)]'
                      : tsErrors.length > 0
                      ? 'bg-red-500/15 text-red-400'
                      : 'bg-emerald-500/15 text-emerald-400'
                  )}
                >
                  {tsCompiling ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      TS kompilyasiya edilir...
                    </>
                  ) : tsErrors.length > 0 ? (
                    <>
                      <AlertTriangle className="w-3 h-3" />
                      TS Kompilyasiya Xətası
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3 h-3" />
                      TS → JS Hazırdır
                    </>
                  )}
                </span>
              )}
            </div>
          </div>

          {/* CodeMirror Editor */}
          <div
            data-testid={`codemirror-${activeLang}`}
            className="rounded-xl overflow-hidden border border-[var(--wo-glass-border)]"
          >
            <CodeMirror
              value={activeValue}
              height="220px"
              theme={themeResolved === 'dark' ? oneDark : 'light'}
              extensions={cmExtensions}
              readOnly={!canWriteCode}
              editable={canWriteCode}
              onChange={(val) => setActiveValue(val)}
              basicSetup={{
                lineNumbers: true,
                highlightActiveLineGutter: true,
                foldGutter: true,
                autocompletion: true,
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--wo-text-muted)]">
            <span>
              Ölçü: {formatBytes(activeValue.length)} /{' '}
              {activeLang === 'html'
                ? `${Math.round(MODULE_CODE_LIMITS.HTML_BYTES / 1024)} KB`
                : activeLang === 'css'
                ? `${Math.round(MODULE_CODE_LIMITS.CSS_BYTES / 1024)} KB`
                : '100 KB'}
            </span>
            {activeLang === 'ts' && (
              <span>Saxlandıqda esbuild ilə avtomatik JavaScript-ə kompilyasiya olunur</span>
            )}
          </div>

          {/* Explicit TS / JS Compilation Diagnostics Banner */}
          {tsErrors.length > 0 && (
            <div
              data-testid="ts-compile-error-box"
              className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-300 flex flex-col gap-1"
            >
              <span className="font-bold text-red-400 inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                TypeScript kompilyasiya xətası (saxlamağa icazə verilmir):
              </span>
              {tsErrors.map((err, i) => (
                <span key={i} className="font-mono text-[11px]">
                  Sətir {err.line}:{err.column} — {err.text}
                </span>
              ))}
            </div>
          )}

          {jsSyntaxError && (
            <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-300 font-mono">
              JS Sintaksis Xətası: {jsSyntaxError}
            </div>
          )}
        </div>
      ) : (
        /* ZIP Upload Mode */
        <div className="flex flex-col gap-3">
          <button
            type="button"
            disabled={!canWriteCode || zipUploading}
            onClick={() => zipInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              if (canWriteCode) setZipDragging(true);
            }}
            onDragLeave={() => setZipDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setZipDragging(false);
              const file = e.dataTransfer.files?.[0];
              void handleZipSelect(file);
            }}
            className={cn(
              'w-full rounded-2xl border-2 border-dashed p-5 flex flex-col items-center justify-center gap-2 text-center transition-colors',
              canWriteCode ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed',
              zipDragging
                ? 'border-[#FF4E00] bg-[#FF4E00]/10'
                : 'border-[var(--wo-glass-border-strong)] hover:border-[#FF4E00]/70 bg-black/10'
            )}
          >
            {zipUploading ? (
              <Loader2 className="w-7 h-7 text-[#FF4E00] animate-spin" />
            ) : (
              <UploadCloud className="w-7 h-7 text-[#FF4E00]" />
            )}
            <span className="text-sm font-semibold text-[var(--wo-text-primary)]">
              {zipUploading
                ? 'ZIP arxivi yoxlanılır və çıxarılır...'
                : 'ZIP modul paketini yükləmək üçün klikləyin və ya buraya sürükləyin'}
            </span>
            <span className="text-xs text-[var(--wo-text-muted)]">
              Kökdə index.html məcburidir · Maks. 10 MB · İcazəli: html, css, js, ts, json, svg, png, jpg, webp, woff2
            </span>
          </button>

          <input
            ref={zipInputRef}
            type="file"
            accept=".zip,application/zip"
            className="sr-only"
            data-testid="module-zip-input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleZipSelect(f);
            }}
          />

          {zipError && (
            <div
              data-testid="zip-upload-error"
              className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-300 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{zipError}</span>
            </div>
          )}

          {draft.zipFiles.length > 0 ? (
            <div className="rounded-xl border border-[var(--wo-glass-border)] p-3 bg-black/15 flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--wo-text-primary)]">
                  Yüklənmiş arxiv ({draft.zipFiles.length} fayl)
                </span>
                <Badge tone="success">Giriş: {draft.entryPath || 'index.html'}</Badge>
              </div>
              <div className="max-h-32 overflow-y-auto flex flex-col gap-1">
                {draft.zipFiles.map((f) => (
                  <div
                    key={f.path}
                    className="flex items-center justify-between px-2.5 py-1 rounded-lg bg-black/20 text-[11px]"
                  >
                    <span className="font-mono text-[var(--wo-text-primary)] truncate">
                      {f.path}
                    </span>
                    <span className="text-[var(--wo-text-muted)] shrink-0 ml-2">
                      {formatBytes(f.sizeBytes)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-xs text-[var(--wo-text-muted)] text-center py-1">
              Hələ ZIP arxivi yüklənməyib.
            </div>
          )}
        </div>
      )}

      {/* Version History Panel (Edit Flow) */}
      {moduleId && showVersions && (
        <div
          data-testid="module-version-history"
          className="rounded-xl border border-[var(--wo-glass-border)] p-3 bg-black/15 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--wo-text-primary)] inline-flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[#FF4E00]" />
              Versiya tarixçəsi (son saxlamalar)
            </span>
          </div>

          {versionsLoading ? (
            <div className="py-3 text-xs text-[var(--wo-text-muted)] flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Versiyalar yüklənir...
            </div>
          ) : versions.length === 0 ? (
            <div className="py-2 text-xs text-[var(--wo-text-muted)]">
              Versiya tarixçəsi boşdur.
            </div>
          ) : (
            <div className="max-h-44 overflow-y-auto flex flex-col gap-1.5">
              {versions.map((ver, idx) => (
                <div
                  key={ver.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/20 border border-[var(--wo-glass-border)] text-xs"
                >
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[var(--wo-text-primary)]">
                        v{ver.versionNumber}
                      </span>
                      <Badge tone={ver.inputMode === 'zip' ? 'info' : 'neutral'}>
                        {ver.inputMode === 'zip' ? 'ZIP' : 'Redaktor'}
                      </Badge>
                      {idx === 0 && <Badge tone="success">Cari</Badge>}
                    </div>
                    <span className="text-[11px] text-[var(--wo-text-muted)] truncate">
                      {ver.commitNote || 'Saxlanıldı'} · {ver.createdBy} ·{' '}
                      {formatDateAz(ver.createdAt)}
                    </span>
                  </div>
                  {idx > 0 && canWriteCode && onRollbackVersion && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={rollingBackVersionId === ver.id}
                      onClick={() => void onRollbackVersion(ver.id)}
                      leftIcon={<RotateCcw className="w-3 h-3" />}
                    >
                      Bu versiyaya qayıt
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Live Sandboxed Preview */}
      {showPreview && (
        <ModuleSandboxPreview
          draft={previewDraft}
          themeResolved={themeResolved}
          minHeight={230}
        />
      )}
    </div>
  );
}
