import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Globe,
  GripVertical,
  Maximize2,
  Monitor,
  Plus,
  Rocket,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
} from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { useAudit } from '../../../lib/audit/useAudit';
import { useTheme } from '../../../lib/theme/useTheme';
import { Can } from '../../../lib/rbac/usePermission';
import { cn } from '../../../lib/utils/cn';
import { BLOCK_CATALOG, INITIAL_PAGE_BLOCKS } from '../services/blockSchema';
import {
  BLOCK_CSS_LIMIT,
  BLOCK_HTML_LIMIT,
  BLOCK_JS_LIMIT,
  canonicalBlocksJson,
  generateDefaultBlockCss,
  generateDefaultBlockHtml,
  generateDefaultBlockJs,
  hasBlockCustomCode,
  validateBlocksForPublish,
} from '../services/blockCodeSandbox';
import {
  fetchLatestPublishedSite,
  fetchWebsitePageBlocks,
  publishWebsiteSite,
  saveWebsitePageBlocks,
  type PublishStatusResponse,
} from '../services/pageBlocksApi';
import { BlockCodeEditorModal } from '../components/BlockCodeEditorModal';
import { BlockCodeSandboxPreview } from '../components/BlockCodeSandboxPreview';
import type { BlockType, PageBlock } from '../types';
import {
  Badge,
  Button,
  GlassCard,
  Input,
  Modal,
  Switch,
  Textarea,
  toast,
} from '../../../components/ui';

type PreviewDevice = 'desktop' | 'tablet' | 'mobile';
type InspectorTab = 'general' | 'code';
type CodeLangTab = 'html' | 'css' | 'js';

function cloneBlocks(list: PageBlock[]): PageBlock[] {
  return JSON.parse(JSON.stringify(list)) as PageBlock[];
}

function SortableBlockRow({
  block,
  selected,
  onSelect,
  onOpenCode,
  onToggleVisibility,
  onMove,
  onDuplicate,
  onDelete,
  isFirst,
  isLast,
}: {
  block: PageBlock;
  selected: boolean;
  onSelect: () => void;
  onOpenCode: () => void;
  onToggleVisibility: () => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  isFirst: boolean;
  isLast: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: block.id,
  });

  const meta = BLOCK_CATALOG.find((b) => b.type === block.type);
  const customActive = Boolean(block.props.codeEnabled || hasBlockCustomCode(block));

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onClick={onSelect}
      className={cn(
        'p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2',
        selected
          ? 'border-[#FF4E00] bg-[#FF4E00]/12'
          : 'border-[var(--wo-glass-border)] glass-surface-subtle hover:border-[var(--wo-glass-border-strong)]',
        !block.visible && 'opacity-55'
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          aria-label="Sürüklə"
          {...attributes}
          {...listeners}
          onClick={(e) => e.stopPropagation()}
          className="text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] cursor-grab p-1"
        >
          <GripVertical className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="text-xs font-bold text-[var(--wo-text-primary)] truncate">
              {meta?.label ?? block.type}
            </p>
            {block.props.codeEnabled && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#FF4E00]/15 text-[#FF4E00] shrink-0">
                KOD
              </span>
            )}
          </div>
          <p className="text-[11px] text-[var(--wo-text-muted)] truncate">
            {block.props.heading}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          aria-label="HTML / CSS / JS redaktə et"
          title="HTML / CSS / JS redaktə et"
          onClick={onOpenCode}
          className={cn(
            'p-1.5 rounded-lg cursor-pointer transition-colors',
            customActive
              ? 'text-[#FF4E00] bg-[#FF4E00]/12'
              : 'text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)]'
          )}
        >
          <Code2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={isFirst}
          aria-label="Yuxarı qaldır"
          onClick={() => onMove(-1)}
          className="p-1.5 rounded-lg text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] disabled:opacity-30 cursor-pointer"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={isLast}
          aria-label="Aşağı endir"
          onClick={() => onMove(1)}
          className="p-1.5 rounded-lg text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] disabled:opacity-30 cursor-pointer"
        >
          <ArrowDown className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label={block.visible ? 'Gizlət' : 'Göstər'}
          onClick={onToggleVisibility}
          className="p-1.5 rounded-lg text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] cursor-pointer"
        >
          {block.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          aria-label="Kopyala"
          onClick={onDuplicate}
          className="p-1.5 rounded-lg text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Bloku sil"
          onClick={onDelete}
          className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function PageEditorPage() {
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());
  const updateWebsite = useAuthStore((s) => s.updateWebsite);
  const { logAction } = useAudit();
  const { resolved } = useTheme();

  const [blocks, setBlocks] = useState<PageBlock[]>(INITIAL_PAGE_BLOCKS);
  const [selectedId, setSelectedId] = useState<string>(INITIAL_PAGE_BLOCKS[0].id);
  const [device, setDevice] = useState<PreviewDevice>('desktop');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('general');
  const [codeLangTab, setCodeLangTab] = useState<CodeLangTab>('html');
  const [codeModalOpen, setCodeModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Publish state
  const [publishStatus, setPublishStatus] = useState<PublishStatusResponse>({
    status: activeWebsite.status === 'published' ? 'published' : 'draft',
    versionNumber: null,
    publishedAt: null,
    publishedBlocksHash: null,
    publishedBlocksJson: null,
  });
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishProgress, setPublishProgress] = useState(0);
  const [publishStepLabel, setPublishStepLabel] = useState('');
  const [publishedViewOpen, setPublishedViewOpen] = useState(false);
  const [publishedHtmlView, setPublishedHtmlView] = useState<string | null>(null);
  const [publishedMeta, setPublishedMeta] = useState<{
    versionNumber: number;
    publishedAt: string;
  } | null>(null);

  // Revision backup snapshots for non-destructive rollback ("Sıfırla")
  const [revisionHistory, setRevisionHistory] = useState<PageBlock[][]>([]);
  const manualDisabledRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    manualDisabledRef.current.clear();
    setRevisionHistory([]);
    fetchWebsitePageBlocks()
      .then(({ blocks: loaded, publishStatus: pub }) => {
        if (cancelled) return;
        const nextBlocks = loaded.length > 0 ? loaded : INITIAL_PAGE_BLOCKS;
        setBlocks(nextBlocks);
        setSelectedId(nextBlocks[0].id);
        setPublishStatus(pub);
      })
      .catch(() => {
        if (!cancelled) {
          setBlocks(INITIAL_PAGE_BLOCKS);
          setSelectedId(INITIAL_PAGE_BLOCKS[0].id);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeOrg.id, activeWebsite.id]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  );

  const selectedBlock = blocks.find((b) => b.id === selectedId) ?? blocks[0] ?? null;

  const pushRevisionSnapshot = (snapshotBlocks: PageBlock[]) => {
    setRevisionHistory((prev) => [...prev.slice(-14), cloneBlocks(snapshotBlocks)]);
  };

  const handleRestoreLastRevision = () => {
    if (revisionHistory.length === 0) return;
    const last = revisionHistory[revisionHistory.length - 1];
    setRevisionHistory((prev) => prev.slice(0, -1));
    setBlocks(last);
    if (!last.some((b) => b.id === selectedId) && last[0]) {
      setSelectedId(last[0].id);
    }
    toast('Əvvəlki geri dönüş nöqtəsinə qaytarıldı', 'info');
  };

  const currentCanonical = useMemo(() => canonicalBlocksJson(blocks), [blocks]);
  const hasUnpublishedChanges = useMemo(() => {
    if (publishStatus.status !== 'published' || !publishStatus.publishedBlocksJson) {
      return blocks.length > 0;
    }
    return currentCanonical !== publishStatus.publishedBlocksJson;
  }, [blocks.length, currentCanonical, publishStatus]);

  const publishValidation = useMemo(
    () => validateBlocksForPublish(blocks),
    [blocks]
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    pushRevisionSnapshot(blocks);
    setBlocks((items) => {
      const oldIndex = items.findIndex((i) => i.id === active.id);
      const newIndex = items.findIndex((i) => i.id === over.id);
      return arrayMove(items, oldIndex, newIndex);
    });
  };

  const addBlock = (type: BlockType) => {
    const def = BLOCK_CATALOG.find((b) => b.type === type);
    if (!def) return;
    pushRevisionSnapshot(blocks);
    const created: PageBlock = {
      id: `blk-${type}-${Date.now()}`,
      type,
      visible: true,
      props: {
        ...def.defaultProps,
        items: def.defaultProps.items ? def.defaultProps.items.map((i) => ({ ...i })) : undefined,
      },
    };
    setBlocks((prev) => [...prev, created]);
    setSelectedId(created.id);
    setCatalogOpen(false);
    toast(`"${def.label}" bloku əlavə edildi`, 'success');
  };

  const updateSelectedProp = (patch: Partial<PageBlock['props']>, recordBackup = false) => {
    if (!selectedBlock) return;
    if (recordBackup) {
      pushRevisionSnapshot(blocks);
    }
    setBlocks((prev) =>
      prev.map((b) =>
        b.id === selectedBlock.id ? { ...b, props: { ...b.props, ...patch } } : b
      )
    );
  };

  const handleToggleCodeEnabled = (checked: boolean) => {
    if (!selectedBlock) return;
    if (checked) {
      manualDisabledRef.current.delete(selectedBlock.id);
    } else {
      manualDisabledRef.current.add(selectedBlock.id);
    }
    updateSelectedProp({ codeEnabled: checked }, true);
  };

  const handleInlineCodeChange = (lang: CodeLangTab, value: string) => {
    if (!selectedBlock) return;
    const patch: Partial<PageBlock['props']> =
      lang === 'html'
        ? { customHtml: value }
        : lang === 'css'
        ? { customCss: value }
        : { customJs: value };

    // Auto-enable custom code mode when user writes code unless they explicitly turned it OFF
    if (
      value.trim() &&
      !selectedBlock.props.codeEnabled &&
      !manualDisabledRef.current.has(selectedBlock.id)
    ) {
      patch.codeEnabled = true;
    }
    updateSelectedProp(patch);
  };

  const handleGenerateInlineStarter = () => {
    if (!selectedBlock) return;
    pushRevisionSnapshot(blocks);
    manualDisabledRef.current.delete(selectedBlock.id);
    updateSelectedProp({
      customHtml: selectedBlock.props.customHtml?.trim()
        ? selectedBlock.props.customHtml
        : generateDefaultBlockHtml(selectedBlock),
      customCss: selectedBlock.props.customCss?.trim()
        ? selectedBlock.props.customCss
        : generateDefaultBlockCss(selectedBlock),
      customJs: selectedBlock.props.customJs?.trim()
        ? selectedBlock.props.customJs
        : generateDefaultBlockJs(selectedBlock),
      codeEnabled: true,
    });
    toast('Blokdan HTML / CSS / JS şablonu dolduruldu', 'info');
  };

  const moveBlock = (id: string, dir: -1 | 1) => {
    pushRevisionSnapshot(blocks);
    setBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === id);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      return arrayMove(prev, idx, nextIdx);
    });
  };

  const handleSaveDraft = async () => {
    setSaving(true);
    try {
      const res = await saveWebsitePageBlocks(blocks);
      setBlocks(res.blocks);
      logAction({
        module: 'page-editor',
        action: 'save_blocks',
        target: activeWebsite.name,
        details: `${res.savedCount} blok (${
          res.blocks.filter((b) => b.props.codeEnabled).length
        } xüsusi kodlu) yadda saxlanıldı.`,
      });
      toast(`${res.savedCount} blok yadda saxlanıldı`, 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Bloklar yadda saxlanıla bilmədi',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmPublish = async () => {
    if (!publishValidation.valid) {
      toast(publishValidation.errors[0]?.message || 'Yayım doğrulaması uğursuz oldu', 'error');
      return;
    }

    setPublishing(true);
    setPublishProgress(25);
    setPublishStepLabel('Bloklar və JS sintaksisi yoxlanılır...');

    try {
      await new Promise((r) => setTimeout(r, 150));
      setPublishProgress(60);
      setPublishStepLabel('Ehtiyat nüsxə və statik sandbox səhifəsi hazırlanır...');

      const res = await publishWebsiteSite(blocks);
      setPublishProgress(100);
      setPublishStepLabel(`v${res.versionNumber} uğurla yayımlandı!`);

      const nextCanonical = canonicalBlocksJson(res.blocks);
      setBlocks(res.blocks);
      setPublishStatus({
        status: 'published',
        versionNumber: res.versionNumber,
        publishedAt: res.publishedAt,
        publishedBlocksHash: res.blocksHash,
        publishedBlocksJson: nextCanonical,
      });
      setPublishedHtmlView(res.publishedHtml);
      setPublishedMeta({
        versionNumber: res.versionNumber,
        publishedAt: res.publishedAt,
      });

      if (activeWebsite.id) {
        updateWebsite(activeOrg.id, activeWebsite.id, { status: 'published' });
      }

      logAction({
        module: 'page-editor',
        action: 'publish',
        target: activeWebsite.name,
        details: `Sayt v${res.versionNumber} yayımlandı (${
          res.blocks.filter((b) => b.visible).length
        } aktiv blok).`,
      });

      toast(
        `${activeWebsite.name} (v${res.versionNumber}) uğurla yayımlandı`,
        'success'
      );

      setTimeout(() => {
        setPublishModalOpen(false);
        setPublishing(false);
        setPublishProgress(0);
      }, 350);
    } catch (err) {
      setPublishing(false);
      setPublishProgress(0);
      setPublishStepLabel('');
      toast(
        err instanceof Error ? err.message : 'Sayt yayımlana bilmədi',
        'error'
      );
    }
  };

  const handleOpenPublishedPreview = async () => {
    try {
      const snap = await fetchLatestPublishedSite();
      setPublishedHtmlView(snap.publishedHtml);
      setPublishedMeta({
        versionNumber: snap.versionNumber,
        publishedAt: snap.publishedAt,
      });
      setPublishedViewOpen(true);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Yayımlanmış versiya tapılmadı',
        'error'
      );
    }
  };

  const handleDownloadStaticHtml = () => {
    if (!publishedHtmlView) return;
    const blob = new Blob([publishedHtmlView], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeWebsite.name.replace(/[^a-z0-9.-]/gi, '_')}-v${
      publishedMeta?.versionNumber ?? 1
    }.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const previewWidthClass =
    device === 'mobile'
      ? 'max-w-[390px]'
      : device === 'tablet'
      ? 'max-w-[768px]'
      : 'max-w-full';

  return (
    <div className="flex flex-col gap-5">
      {/* Top Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
              Səhifə Redaktoru
            </h1>
            <Badge tone={publishStatus.status === 'published' ? 'success' : 'warning'}>
              {publishStatus.status === 'published'
                ? `Yayımlanıb${
                    publishStatus.versionNumber ? ` · v${publishStatus.versionNumber}` : ''
                  }`
                : 'Qaralama'}
            </Badge>
            {hasUnpublishedChanges && (
              <Badge tone="warning">Yayımlanmamış dəyişikliklər var</Badge>
            )}
          </div>
          <p className="text-sm text-[var(--wo-text-muted)] flex flex-wrap items-center gap-2">
            <span>
              Aktiv sayt: <strong className="text-[var(--wo-text-primary)]">{activeWebsite.name}</strong> · Sürüklə-burax vizual blok və HTML / CSS / JS redaktoru
            </span>
            {publishStatus.publishedAt && (
              <span className="inline-flex items-center gap-1 text-xs text-[var(--wo-text-secondary)]">
                <Clock className="w-3.5 h-3.5 text-[#FF4E00]" />
                Son yayım: {new Date(publishStatus.publishedAt).toLocaleString()}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Preview Mode Switcher */}
          <div className="inline-flex items-center p-1 rounded-2xl glass-surface-subtle gap-1">
            {(
              [
                { id: 'desktop', label: 'Masaüstü', icon: Monitor },
                { id: 'tablet', label: 'Planşet', icon: Tablet },
                { id: 'mobile', label: 'Mobil', icon: Smartphone },
              ] as const
            ).map((d) => {
              const Icon = d.icon;
              const active = device === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDevice(d.id)}
                  aria-label={`${d.label} önizləmə`}
                  className={cn(
                    'min-h-[38px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer',
                    active
                      ? 'bg-[#FF4E00] text-white'
                      : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
                  )}
                >
                  <Icon className="w-4 h-4" />
                  <span className="hidden sm:inline">{d.label}</span>
                </button>
              );
            })}
          </div>

          <Can permission="site:edit">
            <Button
              variant="secondary"
              onClick={() => setCatalogOpen(true)}
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Blok əlavə et
            </Button>
            {revisionHistory.length > 0 && (
              <Button
                variant="ghost"
                onClick={handleRestoreLastRevision}
                leftIcon={<RotateCcw className="w-4 h-4" />}
              >
                Geri al ({revisionHistory.length})
              </Button>
            )}
            <Button
              variant="secondary"
              loading={saving}
              onClick={handleSaveDraft}
              leftIcon={<Save className="w-4 h-4" />}
            >
              Yadda saxla
            </Button>
            {publishStatus.versionNumber !== null && (
              <Button
                variant="secondary"
                onClick={handleOpenPublishedPreview}
                leftIcon={<Globe className="w-4 h-4" />}
              >
                Canlı Versiya
              </Button>
            )}
            <Button
              data-testid="publish-site-btn"
              onClick={() => setPublishModalOpen(true)}
              leftIcon={<Rocket className="w-4 h-4" />}
            >
              Saytı Yayımla
            </Button>
          </Can>
        </div>
      </div>

      {/* 3-Column Editor Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Block Order & Inspector */}
        <div className="xl:col-span-4 flex flex-col gap-5">
          <GlassCard padding="sm" className="flex flex-col gap-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-bold text-[var(--wo-text-primary)]">
                Səhifə blokları ({blocks.length})
              </h2>
              <button
                type="button"
                onClick={() => setCatalogOpen(true)}
                className="text-xs font-semibold text-[#FF4E00] hover:underline cursor-pointer"
              >
                + Əlavə et
              </button>
            </div>

            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={blocks.map((b) => b.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className="flex flex-col gap-2">
                  {blocks.map((block, idx) => (
                    <SortableBlockRow
                      key={block.id}
                      block={block}
                      selected={selectedBlock?.id === block.id}
                      isFirst={idx === 0}
                      isLast={idx === blocks.length - 1}
                      onSelect={() => setSelectedId(block.id)}
                      onOpenCode={() => {
                        setSelectedId(block.id);
                        setInspectorTab('code');
                        setCodeModalOpen(true);
                      }}
                      onMove={(dir) => moveBlock(block.id, dir)}
                      onToggleVisibility={() => {
                        pushRevisionSnapshot(blocks);
                        setBlocks((prev) =>
                          prev.map((b) =>
                            b.id === block.id ? { ...b, visible: !b.visible } : b
                          )
                        );
                      }}
                      onDuplicate={() => {
                        pushRevisionSnapshot(blocks);
                        const copy: PageBlock = {
                          ...block,
                          id: `blk-${block.type}-${Date.now()}`,
                          props: {
                            ...block.props,
                            items: block.props.items
                              ? block.props.items.map((item) => ({ ...item }))
                              : undefined,
                          },
                        };
                        setBlocks((prev) => [
                          ...prev.slice(0, idx + 1),
                          copy,
                          ...prev.slice(idx + 1),
                        ]);
                        setSelectedId(copy.id);
                      }}
                      onDelete={() => {
                        pushRevisionSnapshot(blocks);
                        setBlocks((prev) => prev.filter((b) => b.id !== block.id));
                        toast('Blok silindi', 'info');
                      }}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          </GlassCard>

          {/* Block Inspector */}
          {selectedBlock && (
            <GlassCard padding="sm" className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--wo-text-primary)]">
                  Blok tənzimləmələri
                </h2>
                <Badge tone="brand">{selectedBlock.type}</Badge>
              </div>

              {/* Inspector Mode Tabs: Ümumi | HTML / CSS / JS */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl glass-surface-subtle">
                <button
                  type="button"
                  onClick={() => setInspectorTab('general')}
                  className={cn(
                    'py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer',
                    inspectorTab === 'general'
                      ? 'bg-[#FF4E00] text-white'
                      : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
                  )}
                >
                  Ümumi
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('code')}
                  className={cn(
                    'py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
                    inspectorTab === 'code'
                      ? 'bg-[#FF4E00] text-white'
                      : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
                  )}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>HTML / CSS / JS</span>
                </button>
              </div>

              {inspectorTab === 'general' ? (
                <div className="flex flex-col gap-4">
                  <Switch
                    label="Blok görünürlüyü"
                    checked={selectedBlock.visible}
                    onChange={(checked) => {
                      pushRevisionSnapshot(blocks);
                      setBlocks((prev) =>
                        prev.map((b) =>
                          b.id === selectedBlock.id ? { ...b, visible: checked } : b
                        )
                      );
                    }}
                  />

                  <Input
                    label="Əsas başlıq"
                    value={selectedBlock.props.heading}
                    onChange={(e) => updateSelectedProp({ heading: e.target.value })}
                  />

                  <Textarea
                    label="Alt mətn / Təsvir"
                    rows={3}
                    value={selectedBlock.props.subheading}
                    onChange={(e) => updateSelectedProp({ subheading: e.target.value })}
                  />

                  {(selectedBlock.type === 'hero' || selectedBlock.type === 'reservation') && (
                    <Input
                      label="Düymə mətni (CTA)"
                      value={selectedBlock.props.ctaLabel ?? ''}
                      onChange={(e) => updateSelectedProp({ ctaLabel: e.target.value })}
                    />
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <Switch
                      label="Xüsusi kod rejimi"
                      checked={Boolean(selectedBlock.props.codeEnabled)}
                      onChange={handleToggleCodeEnabled}
                    />
                    <button
                      type="button"
                      onClick={() => setCodeModalOpen(true)}
                      className="text-xs font-bold text-[#FF4E00] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      Geniş redaktor
                    </button>
                  </div>

                  {hasBlockCustomCode(selectedBlock) && !selectedBlock.props.codeEnabled && (
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2 text-[11px] text-amber-300">
                      <span>Kod yazılıb, lakin önizləmə bağlıdır.</span>
                      <button
                        type="button"
                        onClick={() => handleToggleCodeEnabled(true)}
                        className="px-2.5 py-1 rounded-lg bg-[#FF4E00] text-white font-bold shrink-0 cursor-pointer"
                      >
                        Aktiv et
                      </button>
                    </div>
                  )}

                  {/* Language sub-tabs */}
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl glass-surface-subtle">
                    {(
                      [
                        {
                          id: 'html',
                          label: 'HTML',
                          has: Boolean(selectedBlock.props.customHtml?.trim()),
                        },
                        {
                          id: 'css',
                          label: 'CSS',
                          has: Boolean(selectedBlock.props.customCss?.trim()),
                        },
                        {
                          id: 'js',
                          label: 'JS',
                          has: Boolean(selectedBlock.props.customJs?.trim()),
                        },
                      ] as const
                    ).map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => setCodeLangTab(lang.id)}
                        className={cn(
                          'py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
                          codeLangTab === lang.id
                            ? 'bg-[var(--wo-surface-strong)] text-[var(--wo-text-primary)] shadow-sm'
                            : 'text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)]'
                        )}
                      >
                        <span>{lang.label}</span>
                        {lang.has && <span className="w-1.5 h-1.5 rounded-full bg-[#FF4E00]" />}
                      </button>
                    ))}
                  </div>

                  <textarea
                    data-testid={`inspector-code-${codeLangTab}`}
                    aria-label={`${codeLangTab.toUpperCase()} kodu`}
                    spellCheck={false}
                    rows={8}
                    value={
                      codeLangTab === 'html'
                        ? selectedBlock.props.customHtml ?? ''
                        : codeLangTab === 'css'
                        ? selectedBlock.props.customCss ?? ''
                        : selectedBlock.props.customJs ?? ''
                    }
                    onChange={(e) => handleInlineCodeChange(codeLangTab, e.target.value)}
                    placeholder={
                      codeLangTab === 'html'
                        ? '<section class="wo-block">...</section>'
                        : codeLangTab === 'css'
                        ? '.wo-block { padding: 24px; }'
                        : "document.querySelector('.wo-cta')?.addEventListener('click', ...);"
                    }
                    className="w-full rounded-2xl border border-[var(--wo-glass-border)] bg-[#110F0E] text-[#F5F2EE] font-mono text-xs leading-relaxed p-3 focus:outline-none focus:ring-2 focus:ring-[#FF4E00]/60 resize-y"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={handleGenerateInlineStarter}
                      leftIcon={<Sparkles className="w-3.5 h-3.5" />}
                    >
                      Şablon yarat
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => setCodeModalOpen(true)}
                      leftIcon={<Code2 className="w-3.5 h-3.5" />}
                    >
                      3-lü Kod Redaktoru
                    </Button>
                  </div>
                </div>
              )}
            </GlassCard>
          )}
        </div>

        {/* Right: Live Website Preview Canvas */}
        <GlassCard className="xl:col-span-8 flex flex-col gap-4">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--wo-glass-border)]">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-red-400/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
              <span className="ml-2 text-xs text-[var(--wo-text-muted)] font-medium">
                {activeWebsite.domain}
              </span>
            </div>
            <Badge tone="info">{device.toUpperCase()} önizləmə</Badge>
          </div>

          <div
            data-testid="page-editor-preview"
            className={cn(
              'mx-auto w-full rounded-2xl border border-[var(--wo-glass-border)] bg-[var(--wo-canvas-elevated)] overflow-hidden transition-all duration-300',
              previewWidthClass
            )}
          >
            {blocks.filter((b) => b.visible).length === 0 ? (
              <div className="p-12 text-center text-sm text-[var(--wo-text-muted)]">
                Görünən blok yoxdur. Sol paneldən yeni blok əlavə edin.
              </div>
            ) : (
              blocks
                .filter((b) => b.visible)
                .map((block) =>
                  block.props.codeEnabled ? (
                    <BlockCodeSandboxPreview
                      key={block.id}
                      block={block}
                      themeResolved={resolved}
                      selected={selectedBlock?.id === block.id}
                      onSelect={() => setSelectedId(block.id)}
                      onEditCode={() => {
                        setSelectedId(block.id);
                        setInspectorTab('code');
                        setCodeModalOpen(true);
                      }}
                    />
                  ) : (
                    <section
                      key={block.id}
                      onClick={() => setSelectedId(block.id)}
                      className={cn(
                        'p-6 sm:p-8 border-b border-[var(--wo-glass-border)] last:border-0 transition-colors cursor-pointer',
                        selectedBlock?.id === block.id && 'ring-2 ring-inset ring-[#FF4E00]/60'
                      )}
                    >
                      {block.type === 'hero' ? (
                        <div className="py-6 flex flex-col items-start gap-4">
                          <Badge tone="brand">{activeWebsite.name}</Badge>
                          <h2 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] leading-tight max-w-2xl">
                            {block.props.heading}
                          </h2>
                          <p className="text-sm text-[var(--wo-text-secondary)] max-w-xl leading-relaxed">
                            {block.props.subheading}
                          </p>
                          {block.props.ctaLabel && (
                            <span className="inline-flex items-center px-5 py-2.5 rounded-2xl bg-[#FF4E00] text-white text-xs font-bold shadow-[0_6px_16px_rgba(255,78,0,0.35)]">
                              {block.props.ctaLabel}
                            </span>
                          )}
                        </div>
                      ) : block.type === 'footer' ? (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[var(--wo-text-muted)]">
                          <span className="font-bold text-[var(--wo-text-primary)]">
                            {block.props.heading}
                          </span>
                          <span>{block.props.subheading}</span>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-4">
                          <div>
                            <h3 className="text-lg sm:text-xl font-bold text-[var(--wo-text-primary)]">
                              {block.props.heading}
                            </h3>
                            <p className="text-xs sm:text-sm text-[var(--wo-text-muted)] mt-1">
                              {block.props.subheading}
                            </p>
                          </div>

                          {block.props.items && block.props.items.length > 0 && (
                            <div
                              className={cn(
                                'grid gap-3',
                                device === 'mobile' ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3'
                              )}
                            >
                              {block.props.items.map((item, i) => (
                                <div
                                  key={i}
                                  className="p-4 rounded-2xl glass-surface-subtle flex flex-col gap-1"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-bold text-[var(--wo-text-primary)]">
                                      {item.title}
                                    </span>
                                    {item.meta && (
                                      <span className="text-xs font-bold text-[#FF4E00] tabular-nums">
                                        {item.meta}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-[var(--wo-text-muted)] leading-relaxed">
                                    {item.detail}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}

                          {block.type === 'reservation' && block.props.ctaLabel && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              <span className="px-4 py-2 rounded-xl bg-[#FF4E00] text-white text-xs font-bold">
                                {block.props.ctaLabel}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                  )
                )
            )}
          </div>
        </GlassCard>
      </div>

      {/* Add Block Catalog Modal */}
      <Modal
        open={catalogOpen}
        onClose={() => setCatalogOpen(false)}
        title="Səhifəyə yeni blok əlavə et"
        description="Aşağıdakı 12 hazır sxem blokundan istədiyinizi seçin."
        size="lg"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {BLOCK_CATALOG.map((item) => (
            <button
              key={item.type}
              type="button"
              onClick={() => addBlock(item.type)}
              className="p-4 rounded-2xl glass-surface-subtle hover:border-[#FF4E00] text-left transition-all cursor-pointer flex flex-col gap-1"
            >
              <span className="text-sm font-bold text-[var(--wo-text-primary)]">
                {item.label}
              </span>
              <span className="text-xs text-[var(--wo-text-muted)]">{item.description}</span>
            </button>
          ))}
        </div>
      </Modal>

      {/* Full HTML / CSS / JS Block Code Editor Modal */}
      <BlockCodeEditorModal
        open={codeModalOpen}
        block={selectedBlock}
        themeResolved={resolved}
        onClose={() => setCodeModalOpen(false)}
        onApply={(patch) => {
          if (selectedBlock) {
            if (patch.codeEnabled) {
              manualDisabledRef.current.delete(selectedBlock.id);
            } else {
              manualDisabledRef.current.add(selectedBlock.id);
            }
          }
          updateSelectedProp(patch, true);
          toast('Blokun HTML / CSS / JS kodu yeniləndi', 'success');
        }}
      />

      {/* Publish Confirmation & Validation Modal */}
      <Modal
        open={publishModalOpen}
        onClose={() => {
          if (!publishing) setPublishModalOpen(false);
        }}
        title="Saytı Yayımla"
        description={`${activeWebsite.name} üçün yayım öncəsi yoxlama və təsdiq`}
        size="md"
      >
        <div className="flex flex-col gap-4">
          <div className="p-3.5 rounded-2xl glass-surface-subtle border border-[var(--wo-glass-border)] flex flex-col gap-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--wo-text-muted)]">Görünən bloklar</span>
              <span className="font-bold text-[var(--wo-text-primary)]">
                {publishValidation.visibleCount} ədəd
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--wo-text-muted)]">Xüsusi kodlu bloklar (Sandbox)</span>
              <span className="font-bold text-[#FF4E00]">
                {publishValidation.customCodeCount} ədəd
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--wo-text-muted)]">Limitlər (HTML/CSS/JS)</span>
              <span className="font-semibold text-[var(--wo-text-secondary)]">
                {BLOCK_HTML_LIMIT.toLocaleString()} / {BLOCK_CSS_LIMIT.toLocaleString()} /{' '}
                {BLOCK_JS_LIMIT.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--wo-text-muted)]">Avtomatik geri dönüş nüsxəsi</span>
              <span className="font-semibold text-emerald-400">30 günlük yedək yaradılacaq</span>
            </div>
          </div>

          {publishValidation.errors.length > 0 && (
            <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 flex flex-col gap-1.5 text-xs text-red-300">
              <span className="font-bold flex items-center gap-1.5 text-red-400">
                <AlertTriangle className="w-4 h-4" />
                Yayım bloklandı ({publishValidation.errors.length} xəta)
              </span>
              {publishValidation.errors.map((err, i) => (
                <span key={i}>
                  • [{err.blockLabel}] {err.message}
                </span>
              ))}
            </div>
          )}

          {publishValidation.warnings.length > 0 && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col gap-1.5 text-xs text-amber-300">
              <span className="font-bold flex items-center gap-1.5 text-amber-400">
                <AlertTriangle className="w-4 h-4" />
                Diqqət ({publishValidation.warnings.length} xəbərdarlıq)
              </span>
              {publishValidation.warnings.map((w, i) => (
                <span key={i}>
                  • [{w.blockLabel}] {w.message}
                </span>
              ))}
            </div>
          )}

          {publishValidation.valid && publishValidation.warnings.length === 0 && (
            <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-2 text-xs text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Bütün yoxlamalar uğurla keçdi. Sayt yayımlanmağa hazırdır.</span>
            </div>
          )}

          {publishing && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--wo-text-secondary)]">{publishStepLabel}</span>
                <span className="font-bold text-[#FF4E00]">{publishProgress}%</span>
              </div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[#FF4E00] transition-all duration-200"
                  style={{ width: `${publishProgress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <Button
              variant="secondary"
              disabled={publishing}
              onClick={() => setPublishModalOpen(false)}
            >
              Ləğv et
            </Button>
            <Button
              loading={publishing}
              disabled={!publishValidation.valid}
              onClick={handleConfirmPublish}
              leftIcon={<Rocket className="w-4 h-4" />}
            >
              Təsdiqlə və Yayımla
            </Button>
          </div>
        </div>
      </Modal>

      {/* Published Site Sandbox Preview & Static HTML Export Modal */}
      <Modal
        open={publishedViewOpen}
        onClose={() => setPublishedViewOpen(false)}
        title={`Canlı Yayımlanmış Versiya · ${activeWebsite.name}`}
        description={
          publishedMeta
            ? `Versiya v${publishedMeta.versionNumber} · ${new Date(
                publishedMeta.publishedAt
              ).toLocaleString()}`
            : undefined
        }
        size="xl"
      >
        <div className="flex flex-col gap-4">
          {publishedHtmlView && (
            <iframe
              title="Yayımlanmış sayt önizləməsi"
              sandbox="allow-scripts"
              srcDoc={publishedHtmlView}
              className="w-full h-[540px] rounded-2xl border border-[var(--wo-glass-border)] bg-[#161311]"
            />
          )}
          <div className="flex items-center justify-between gap-2">
            <Badge tone="neutral">İzolyasiyalı Sandbox · Xüsusi kodlar qorunur</Badge>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                onClick={handleDownloadStaticHtml}
                leftIcon={<Download className="w-4 h-4" />}
              >
                Statik HTML Endir
              </Button>
              <Button onClick={() => setPublishedViewOpen(false)}>Bağla</Button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
