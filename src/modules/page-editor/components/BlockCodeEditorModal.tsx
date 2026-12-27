import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Columns3,
  Eye,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button, Modal, Switch, toast } from '../../../components/ui';
import { cn } from '../../../lib/utils/cn';
import type { PageBlock } from '../types';
import {
  BLOCK_CSS_LIMIT,
  BLOCK_HTML_LIMIT,
  BLOCK_JS_LIMIT,
  generateDefaultBlockCss,
  generateDefaultBlockHtml,
  generateDefaultBlockJs,
  validateJsSyntaxClient,
} from '../services/blockCodeSandbox';
import { BlockCodeSandboxPreview } from './BlockCodeSandboxPreview';

type CodeLang = 'html' | 'css' | 'js';
type LayoutMode = 'tabs' | 'split';

interface CodeBackupSnapshot {
  customHtml: string;
  customCss: string;
  customJs: string;
  codeEnabled: boolean;
}

export interface BlockCodeEditorModalProps {
  open: boolean;
  block: PageBlock | null;
  themeResolved: 'dark' | 'light';
  onClose: () => void;
  onApply: (patch: {
    customHtml?: string;
    customCss?: string;
    customJs?: string;
    codeEnabled: boolean;
  }) => void;
}

function handleEditorKeyDown(
  e: React.KeyboardEvent<HTMLTextAreaElement>,
  value: string,
  onChange: (next: string) => void
) {
  if (e.key === 'Tab') {
    e.preventDefault();
    const target = e.currentTarget;
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const next = `${value.slice(0, start)}  ${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      target.selectionStart = target.selectionEnd = start + 2;
    });
  }
}

export function BlockCodeEditorModal({
  open,
  block,
  themeResolved,
  onClose,
  onApply,
}: BlockCodeEditorModalProps) {
  const [activeTab, setActiveTab] = useState<CodeLang>('html');
  const [layout, setLayout] = useState<LayoutMode>('split');
  const [showLivePreview, setShowLivePreview] = useState(true);

  const [html, setHtml] = useState('');
  const [css, setCss] = useState('');
  const [js, setJs] = useState('');
  const [codeEnabled, setCodeEnabled] = useState(true);

  const manualDisableRef = useRef(false);
  const backupSnapshotRef = useRef<CodeBackupSnapshot | null>(null);

  useEffect(() => {
    if (!open || !block) return;
    const snap: CodeBackupSnapshot = {
      customHtml: block.props.customHtml ?? '',
      customCss: block.props.customCss ?? '',
      customJs: block.props.customJs ?? '',
      codeEnabled: Boolean(block.props.codeEnabled),
    };
    backupSnapshotRef.current = snap;
    manualDisableRef.current = false;
    setHtml(snap.customHtml);
    setCss(snap.customCss);
    setJs(snap.customJs);
    setCodeEnabled(snap.codeEnabled);
  }, [open, block]);

  const jsSyntaxError = useMemo(() => validateJsSyntaxClient(js), [js]);

  if (!block) return null;

  const hasAnyCode = Boolean(html.trim() || css.trim() || js.trim());

  const handleCodeChange = (lang: CodeLang, nextVal: string) => {
    if (lang === 'html') setHtml(nextVal);
    if (lang === 'css') setCss(nextVal);
    if (lang === 'js') setJs(nextVal);

    if (nextVal.trim() && !codeEnabled && !manualDisableRef.current) {
      setCodeEnabled(true);
    }
  };

  const handleToggleEnabled = (checked: boolean) => {
    manualDisableRef.current = !checked;
    setCodeEnabled(checked);
  };

  const previewBlock: PageBlock = {
    ...block,
    props: {
      ...block.props,
      customHtml: html,
      customCss: css,
      customJs: js,
      codeEnabled,
    },
  };

  const handleGenerateStarter = () => {
    setHtml(generateDefaultBlockHtml(block));
    setCss(generateDefaultBlockCss(block));
    if (!js.trim()) {
      setJs(generateDefaultBlockJs(block));
    }
    manualDisableRef.current = false;
    setCodeEnabled(true);
    toast('Blokun mövcud görünüşündən HTML / CSS / JS şablonu yaradıldı', 'info');
  };

  const handleRestoreBackup = () => {
    const snap = backupSnapshotRef.current;
    if (!snap) return;
    setHtml(snap.customHtml);
    setCss(snap.customCss);
    setJs(snap.customJs);
    setCodeEnabled(snap.codeEnabled);
    manualDisableRef.current = false;
    toast('Redaktor açılmadan əvvəlki ehtiyat nüsxəyə qaytarıldı', 'info');
  };

  const handleClearAll = () => {
    setHtml('');
    setCss('');
    setJs('');
    setCodeEnabled(false);
    manualDisableRef.current = true;
    toast('Xüsusi kod təmizləndi, vizual rejim seçildi', 'info');
  };

  const handleSave = () => {
    if (html.length > BLOCK_HTML_LIMIT || css.length > BLOCK_CSS_LIMIT || js.length > BLOCK_JS_LIMIT) {
      toast('Kod ölçüsü maksimum simvol limitini aşır', 'error');
      return;
    }
    onApply({
      customHtml: html || undefined,
      customCss: css || undefined,
      customJs: js || undefined,
      codeEnabled: hasAnyCode ? codeEnabled : false,
    });
    onClose();
  };

  const renderCodePane = (
    lang: CodeLang,
    label: string,
    value: string,
    placeholder: string,
    maxLen: number
  ) => {
    const overLimit = value.length > maxLen;
    return (
      <div key={label} className="flex flex-col gap-1.5 min-w-0">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold text-[var(--wo-text-primary)] uppercase tracking-wide">
            {label}
          </span>
          <span
            className={cn(
              'text-[11px] tabular-nums',
              overLimit ? 'text-red-400 font-bold' : 'text-[var(--wo-text-muted)]'
            )}
          >
            {value.length.toLocaleString()} / {maxLen.toLocaleString()}
          </span>
        </div>
        <textarea
          data-testid={`block-code-${lang}`}
          aria-label={`${label} kodu`}
          spellCheck={false}
          value={value}
          onChange={(e) => handleCodeChange(lang, e.target.value)}
          onKeyDown={(e) => handleEditorKeyDown(e, value, (v) => handleCodeChange(lang, v))}
          placeholder={placeholder}
          rows={layout === 'split' ? 8 : 10}
          className="w-full rounded-2xl border border-[var(--wo-glass-border)] bg-[#110F0E] text-[#F5F2EE] font-mono text-xs leading-relaxed p-3 focus:outline-none focus:ring-2 focus:ring-[#FF4E00]/60 resize-y"
        />
      </div>
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Kod Redaktoru · ${block.props.heading || block.type}`}
      description="Hər blok üçün HTML, CSS və JavaScript kodlarını təcrid olunmuş sandbox mühitində redaktə edin."
      size="xl"
    >
      <div className="flex flex-col gap-3.5">
        {/* Controls Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-2xl glass-surface-subtle border border-[var(--wo-glass-border)]">
          <div className="flex flex-wrap items-center gap-2.5">
            <Switch
              label="Xüsusi Kod Aktivdir"
              checked={codeEnabled}
              onChange={handleToggleEnabled}
            />
            <Button
              size="sm"
              variant="secondary"
              onClick={handleGenerateStarter}
              leftIcon={<Sparkles className="w-3.5 h-3.5" />}
            >
              Blokdan Şablon Yarat
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleRestoreBackup}
              leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Sıfırla
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleClearAll}
              leftIcon={<Trash2 className="w-3.5 h-3.5 text-red-400" />}
            >
              Təmizlə
            </Button>
          </div>

          <div className="flex items-center gap-2">
            {js.trim() && (
              <span
                className={cn(
                  'px-2.5 py-1 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1',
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
                    JS Sintaksis OK
                  </>
                )}
              </span>
            )}
            <button
              type="button"
              onClick={() => setLayout((prev) => (prev === 'tabs' ? 'split' : 'tabs'))}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer',
                layout === 'split'
                  ? 'border-[#FF4E00] bg-[#FF4E00]/15 text-[#FF4E00]'
                  : 'border-[var(--wo-glass-border)] text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
              )}
            >
              <Columns3 className="w-3.5 h-3.5" />
              {layout === 'split' ? 'Tablı Görünüş' : '3-lü Split'}
            </button>
            <button
              type="button"
              onClick={() => setShowLivePreview((prev) => !prev)}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer',
                showLivePreview
                  ? 'border-[#FF4E00] bg-[#FF4E00]/15 text-[#FF4E00]'
                  : 'border-[var(--wo-glass-border)] text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
              )}
            >
              <Eye className="w-3.5 h-3.5" />
              Canlı Önizləmə
            </button>
          </div>
        </div>

        {/* Warning if user has custom code while codeEnabled is OFF */}
        {hasAnyCode && !codeEnabled && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-300">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Bu blokda xüsusi kod yazılıb, lakin &quot;Xüsusi Kod Aktivdir&quot; bağlıdır. Sağ önizləmədə göstərmək üçün aktivləşdirin.
            </span>
            <button
              type="button"
              onClick={() => handleToggleEnabled(true)}
              className="px-3 py-1 rounded-xl bg-[#FF4E00] text-white font-bold text-[11px] cursor-pointer"
            >
              İndi Aktivləşdir
            </button>
          </div>
        )}

        {jsSyntaxError && (
          <div className="px-3.5 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 font-mono">
            JS Sintaksis xətası: {jsSyntaxError}
          </div>
        )}

        {/* Language Tabs when in Tabbed Layout */}
        {layout === 'tabs' && (
          <div className="flex items-center gap-1.5 p-1 rounded-2xl glass-surface-subtle w-fit">
            {(
              [
                { id: 'html', label: 'HTML', hasCode: Boolean(html.trim()) },
                { id: 'css', label: 'CSS', hasCode: Boolean(css.trim()) },
                { id: 'js', label: 'JavaScript', hasCode: Boolean(js.trim()) },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer',
                  activeTab === tab.id
                    ? 'bg-[#FF4E00] text-white'
                    : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
                )}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.hasCode && (
                  <span
                    className={cn(
                      'w-1.5 h-1.5 rounded-full',
                      activeTab === tab.id ? 'bg-white' : 'bg-[#FF4E00]'
                    )}
                  />
                )}
              </button>
            ))}
          </div>
        )}

        {/* Code Editors */}
        {layout === 'split' ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {renderCodePane(
              'html',
              'HTML',
              html,
              '<section class="wo-block">...</section>',
              BLOCK_HTML_LIMIT
            )}
            {renderCodePane(
              'css',
              'CSS',
              css,
              '.wo-block { padding: 24px; }',
              BLOCK_CSS_LIMIT
            )}
            {renderCodePane(
              'js',
              'JavaScript',
              js,
              "document.querySelector('.wo-cta')?.addEventListener('click', ...);",
              BLOCK_JS_LIMIT
            )}
          </div>
        ) : (
          <div>
            {activeTab === 'html' &&
              renderCodePane(
                'html',
                'HTML',
                html,
                '<section class="wo-block">\n  <h2>Xüsusi blok başlığı</h2>\n</section>',
                BLOCK_HTML_LIMIT
              )}
            {activeTab === 'css' &&
              renderCodePane(
                'css',
                'CSS',
                css,
                '.wo-block {\n  padding: 28px;\n  border-radius: 20px;\n}',
                BLOCK_CSS_LIMIT
              )}
            {activeTab === 'js' &&
              renderCodePane(
                'js',
                'JavaScript',
                js,
                "// Blok üçün JS\nconst btn = document.querySelector('.wo-cta');",
                BLOCK_JS_LIMIT
              )}
          </div>
        )}

        {/* Live Isolated Sandbox Preview */}
        {showLivePreview && (
          <div className="rounded-2xl overflow-hidden border border-[var(--wo-glass-border)]">
            <BlockCodeSandboxPreview
              block={previewBlock}
              themeResolved={themeResolved}
              minHeight={380}
              debounceMs={350}
            />
          </div>
        )}

        {/* Modal Footer */}
        <div className="flex items-center justify-end gap-2.5 pt-1">
          <Button variant="secondary" onClick={onClose}>
            Ləğv et
          </Button>
          <Button onClick={handleSave}>Kodu Tətbiq Et</Button>
        </div>
      </div>
    </Modal>
  );
}
