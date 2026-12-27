import { useCallback, useEffect, useMemo, useState } from 'react';
import { Code2, Eye, History, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { useAudit } from '../../../lib/audit/useAudit';
import { usePermission } from '../../../lib/rbac/usePermission';
import { useTheme } from '../../../lib/theme/useTheme';
import { formatDateAz } from '../../../lib/utils/format';
import {
  Badge,
  Button,
  ConfirmDialog,
  Drawer,
  GlassCard,
  Input,
  Modal,
  Select,
  Skeleton,
  Table,
  Tabs,
  Textarea,
  toast,
  type BadgeTone,
  type TableColumn,
} from '../../../components/ui';
import type {
  SiteModuleItem,
  SiteModuleStatus,
  SiteModuleVersionItem,
  TsCompileDiagnostic,
} from '../types';
import { hasModuleCode, moduleToDraftInput, validateJsSyntaxBasic } from '../services/moduleSandbox';
import {
  createSiteModuleApi,
  deleteSiteModuleApi,
  fetchSiteModules,
  fetchSiteModuleVersionsApi,
  rollbackSiteModuleVersionApi,
  updateSiteModuleApi,
} from '../services/siteModulesApi';
import {
  ModuleCodeWorkspace,
  type ModuleCodeDraftState,
} from '../components/ModuleCodeWorkspace';
import { ModuleSandboxPreview } from '../components/ModuleSandboxPreview';

const CATEGORIES = ['Görünüş', 'Satış', 'Əlaqə'];

const STATUS_META: Record<SiteModuleStatus, { label: string; tone: BadgeTone }> = {
  active: { label: 'Aktiv', tone: 'success' },
  pending: { label: 'Gözləmədə', tone: 'warning' },
  completed: { label: 'Tamamlandı', tone: 'info' },
  draft: { label: 'Qaralama', tone: 'neutral' },
};

function createEmptyCodeDraft(): ModuleCodeDraftState {
  return {
    inputMode: 'editor',
    htmlCode: '',
    cssCode: '',
    jsCode: '',
    tsCode: '',
    compiledJs: '',
    entryPath: null,
    zipFiles: [],
  };
}

export default function SiteModulesPage() {
  const activeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const activeWebsiteId = useAuthStore((s) => s.activeWebsiteId);
  const userRole = useAuthStore((s) => s.user.role);
  const { can } = usePermission();
  const { logAction } = useAudit();
  const { resolved } = useTheme();

  const canCreate = can('site:create');
  const canEdit = can('site:edit');
  const canDelete = can('site:delete');
  const canWriteCode = userRole === 'SuperAdmin' || canCreate || canEdit;

  const [records, setRecords] = useState<SiteModuleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SiteModuleItem | null>(null);
  const [selected, setSelected] = useState<SiteModuleItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SiteModuleItem | null>(null);

  // Form fields (identical baseline fields + Modul kodu)
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formCategory, setFormCategory] = useState(CATEGORIES[0]);
  const [formStatus, setFormStatus] = useState<SiteModuleStatus>('active');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [codeDraft, setCodeDraft] = useState<ModuleCodeDraftState>(() =>
    createEmptyCodeDraft()
  );
  const [tsStatus, setTsStatus] = useState<{
    compiling: boolean;
    errors: TsCompileDiagnostic[];
  }>({ compiling: false, errors: [] });

  // Version history state (used in both Edit modal and Detail Drawer)
  const [versions, setVersions] = useState<SiteModuleVersionItem[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);

  const loadModules = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchSiteModules();
      setRecords(list);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Modullar yüklənə bilmədi',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [activeOrgId, activeWebsiteId]);

  useEffect(() => {
    void loadModules();
  }, [loadModules]);

  const loadVersions = async (moduleId: string) => {
    setVersionsLoading(true);
    try {
      const list = await fetchSiteModuleVersionsApi(moduleId);
      setVersions(list);
    } catch {
      setVersions([]);
    } finally {
      setVersionsLoading(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('az');
    return records.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLocaleLowerCase('az').includes(q) ||
        item.subtitle.toLocaleLowerCase('az').includes(q) ||
        item.category.toLocaleLowerCase('az').includes(q)
      );
    });
  }, [records, search, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setFormTitle('');
    setFormSubtitle('');
    setFormCategory(CATEGORIES[0]);
    setFormStatus('active');
    setFormNotes('');
    setFormError('');
    setCodeDraft(createEmptyCodeDraft());
    setVersions([]);
    setTsStatus({ compiling: false, errors: [] });
    setModalOpen(true);
  };

  const openEdit = (item: SiteModuleItem) => {
    setEditing(item);
    setFormTitle(item.title);
    setFormSubtitle(item.subtitle);
    setFormCategory(item.category);
    setFormStatus(item.status);
    setFormNotes(item.notes ?? '');
    setFormError('');
    setCodeDraft({
      inputMode: item.inputMode,
      htmlCode: item.htmlCode ?? '',
      cssCode: item.cssCode ?? '',
      jsCode: item.jsCode ?? '',
      tsCode: item.tsCode ?? '',
      compiledJs: item.compiledJs ?? '',
      entryPath: item.entryPath ?? null,
      zipFiles: item.zipFiles ?? [],
    });
    setTsStatus({ compiling: false, errors: [] });
    setModalOpen(true);
    void loadVersions(item.id);
  };

  const openDrawer = (item: SiteModuleItem) => {
    setSelected(item);
    void loadVersions(item.id);
  };

  const handleRollbackVersion = async (moduleId: string, versionId: string) => {
    setRollingBackId(versionId);
    try {
      const res = await rollbackSiteModuleVersionApi(moduleId, versionId);
      setRecords((prev) =>
        prev.map((m) => (m.id === res.module.id ? res.module : m))
      );
      setVersions(res.versions);
      if (editing && editing.id === res.module.id) {
        setEditing(res.module);
        setCodeDraft({
          inputMode: res.module.inputMode,
          htmlCode: res.module.htmlCode ?? '',
          cssCode: res.module.cssCode ?? '',
          jsCode: res.module.jsCode ?? '',
          tsCode: res.module.tsCode ?? '',
          compiledJs: res.module.compiledJs ?? '',
          entryPath: res.module.entryPath ?? null,
          zipFiles: res.module.zipFiles ?? [],
        });
      }
      if (selected && selected.id === res.module.id) {
        setSelected(res.module);
      }
      toast(
        `Modul v${res.module.currentVersion} olaraq əvvəlki versiyaya qaytarıldı`,
        'success'
      );
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Versiyaya qayıtmaq mümkün olmadı',
        'error'
      );
    } finally {
      setRollingBackId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formTitle.trim().length < 2) {
      setFormError('Ad sahəsi ən azı 2 simvol olmalıdır');
      return;
    }

    if (tsStatus.compiling) {
      toast('TypeScript kompilyasiyası tamamlanana qədər gözləyin', 'info');
      return;
    }

    if (tsStatus.errors.length > 0) {
      const first = tsStatus.errors[0];
      toast(
        `TypeScript kompilyasiya xətası (sətir ${first.line}:${first.column}): ${first.text}`,
        'error'
      );
      return;
    }

    if (codeDraft.jsCode.trim()) {
      const jsErr = validateJsSyntaxBasic(codeDraft.jsCode);
      if (jsErr) {
        toast(`JavaScript sintaksis xətası: ${jsErr}`, 'error');
        return;
      }
    }

    if (
      codeDraft.inputMode === 'zip' &&
      codeDraft.zipFiles.length === 0 &&
      !codeDraft.htmlCode.trim()
    ) {
      toast('ZIP rejimində əvvəlcə index.html daxil olan .zip paketi yükləyin', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: formTitle.trim(),
        subtitle:
          formSubtitle.trim() ||
          (editing ? 'Məlumat yeniləndi' : formCategory || 'Yeni qeyd'),
        category: formCategory,
        status: formStatus,
        notes: formNotes.trim(),
        inputMode: codeDraft.inputMode,
        htmlCode: codeDraft.htmlCode || null,
        cssCode: codeDraft.cssCode || null,
        jsCode: codeDraft.jsCode || null,
        tsCode: codeDraft.tsCode || null,
        compiledJs: codeDraft.compiledJs || null,
        entryPath: codeDraft.inputMode === 'zip' ? codeDraft.entryPath || 'index.html' : null,
        zipFiles: codeDraft.zipFiles,
        commitNote: editing ? 'Redaktordan yeniləndi' : 'Yeni modul yaradıldı',
      };

      if (editing) {
        const updated = await updateSiteModuleApi(editing.id, payload);
        setRecords((prev) =>
          prev.map((r) => (r.id === updated.id ? updated : r))
        );
        logAction({
          module: 'site-modules',
          action: 'update',
          target: updated.title,
          details: `Modul məlumatları yeniləndi (v${updated.currentVersion}).`,
        });
        toast('Modul yeniləndi', 'success');
      } else {
        const created = await createSiteModuleApi(payload);
        setRecords((prev) => [created, ...prev]);
        logAction({
          module: 'site-modules',
          action: 'create',
          target: created.title,
          details: 'Yeni modul yaradıldı.',
        });
        toast('Yeni modul əlavə edildi', 'success');
      }
      setModalOpen(false);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Modul saxlanılarkən xəta baş verdi',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteSiteModuleApi(deleteTarget.id);
      setRecords((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      logAction({
        module: 'site-modules',
        action: 'delete',
        target: deleteTarget.title,
        severity: 'warning',
      });
      toast(`"${deleteTarget.title}" silindi`, 'info');
      if (selected?.id === deleteTarget.id) setSelected(null);
      setDeleteTarget(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Silmək mümkün olmadı', 'error');
    }
  };

  const columns: TableColumn<SiteModuleItem>[] = [
    {
      key: 'title',
      header: 'Modul',
      sortable: true,
      sortAccessor: (r) => r.title,
      render: (r) => (
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-[var(--wo-text-primary)] truncate">
              {r.title}
            </span>
            {hasModuleCode(r) && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#FF4E00]/15 text-[#FF4E00] shrink-0 inline-flex items-center gap-1">
                <Code2 className="w-3 h-3" />
                {r.inputMode === 'zip' ? 'ZIP' : `KOD v${r.currentVersion}`}
              </span>
            )}
          </div>
          <span className="text-xs text-[var(--wo-text-muted)] truncate">
            {r.subtitle}
          </span>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Kateqoriya',
      sortable: true,
      sortAccessor: (r) => r.category,
      render: (r) => (
        <span className="text-xs text-[var(--wo-text-secondary)]">{r.category}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortAccessor: (r) => r.status,
      render: (r) => (
        <Badge tone={STATUS_META[r.status].tone}>{STATUS_META[r.status].label}</Badge>
      ),
    },
    {
      key: 'updatedAt',
      header: 'Yenilənmə',
      sortable: true,
      sortAccessor: (r) => r.updatedAt,
      render: (r) => (
        <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
          {formatDateAz(r.updatedAt, 'dd MMM yyyy')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Əməliyyatlar',
      align: 'right',
      render: (r) => (
        <div
          className="inline-flex items-center justify-end gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${r.title} bax`}
            onClick={() => openDrawer(r)}
          >
            <Eye className="w-4 h-4" />
          </Button>
          {canEdit && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${r.title} redaktə et`}
              onClick={() => openEdit(r)}
            >
              <Pencil className="w-4 h-4" />
            </Button>
          )}
          {canDelete && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${r.title} sil`}
              onClick={() => setDeleteTarget(r)}
            >
              <Trash2 className="w-4 h-4 text-red-500" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Sayt Modulları və Splash Ekran
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Sayt üzərində aktiv bölmələr, canlı çat və açılış (splash) ekranı
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {canCreate && (
            <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
              Yeni modul
            </Button>
          )}
        </div>
      </div>

      <GlassCard>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div className="w-full lg:max-w-sm">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Modul üzrə axtar..."
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Modul üzrə axtar"
            />
          </div>
          <Tabs
            activeId={statusFilter}
            onChange={setStatusFilter}
            items={[
              { id: 'all', label: 'Hamısı', count: records.length },
              {
                id: 'active',
                label: 'Aktiv',
                count: records.filter((r) => r.status === 'active').length,
              },
              {
                id: 'pending',
                label: 'Gözləmədə',
                count: records.filter((r) => r.status === 'pending').length,
              },
              {
                id: 'completed',
                label: 'Tamamlandı',
                count: records.filter((r) => r.status === 'completed').length,
              },
            ]}
          />
        </div>

        {loading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-12 rounded-2xl" />
            <Skeleton className="h-12 rounded-2xl" />
            <Skeleton className="h-12 rounded-2xl" />
          </div>
        ) : (
          <Table
            data={filtered}
            columns={columns}
            rowKey={(r) => r.id}
            onRowClick={(r) => openDrawer(r)}
            emptyAction={
              canCreate ? (
                <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
                  İlk qeydi yarat
                </Button>
              ) : undefined
            }
          />
        )}
      </GlassCard>

      {/* Create / Edit Module Modal with Modul kodu */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? 'Modul redaktə et' : 'Yeni modul'}
        size="xl"
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Ad / Başlıq"
              required
              value={formTitle}
              onChange={(e) => {
                setFormTitle(e.target.value);
                setFormError('');
              }}
              error={formError}
              placeholder="Məs. Açılış Splash Ekranı (0.8 san)"
            />
            <Input
              label="Qısa izah"
              value={formSubtitle}
              onChange={(e) => setFormSubtitle(e.target.value)}
              placeholder="Əsas məlumat və ya məsul şəxs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Kateqoriya"
              value={formCategory}
              onChange={(e) => setFormCategory(e.target.value)}
              options={CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
            <Select
              label="Status"
              value={formStatus}
              onChange={(e) => setFormStatus(e.target.value as SiteModuleStatus)}
              options={[
                { value: 'active', label: 'Aktiv' },
                { value: 'pending', label: 'Gözləmədə' },
                { value: 'completed', label: 'Tamamlandı' },
                { value: 'draft', label: 'Qaralama' },
              ]}
            />
          </div>

          <Textarea
            label="Əlavə qeydlər"
            rows={2}
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
            placeholder="İstəyə bağlı qeyd..."
          />

          <ModuleCodeWorkspace
            moduleId={editing?.id}
            title={formTitle}
            subtitle={formSubtitle}
            draft={codeDraft}
            onChange={setCodeDraft}
            themeResolved={resolved}
            canWriteCode={canWriteCode}
            versions={versions}
            versionsLoading={versionsLoading}
            rollingBackVersionId={rollingBackId}
            onRollbackVersion={
              editing
                ? (verId) => handleRollbackVersion(editing.id, verId)
                : undefined
            }
            onTsStatusChange={setTsStatus}
          />

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              Ləğv et
            </Button>
            <Button
              type="submit"
              loading={saving}
              disabled={tsStatus.compiling || tsStatus.errors.length > 0}
            >
              Yadda saxla
            </Button>
          </div>
        </form>
      </Modal>

      {/* Module Details Drawer (with sandbox preview & version history) */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title}
        subtitle={selected?.category}
      >
        {selected && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Badge tone={STATUS_META[selected.status].tone}>
                  {STATUS_META[selected.status].label}
                </Badge>
                <Badge tone="neutral">v{selected.currentVersion}</Badge>
              </div>
              <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
                {formatDateAz(selected.updatedAt)}
              </span>
            </div>

            <div className="glass-surface-subtle rounded-2xl p-4 space-y-3 text-sm">
              <div>
                <span className="text-xs text-[var(--wo-text-muted)] block">Təsvir</span>
                <span className="font-medium text-[var(--wo-text-primary)]">
                  {selected.subtitle}
                </span>
              </div>
              {selected.notes && (
                <div>
                  <span className="text-xs text-[var(--wo-text-muted)] block">Qeydlər</span>
                  <p className="text-[var(--wo-text-secondary)] mt-0.5 leading-relaxed">
                    {selected.notes}
                  </p>
                </div>
              )}
            </div>

            {hasModuleCode(selected) && (
              <ModuleSandboxPreview
                draft={moduleToDraftInput(selected)}
                themeResolved={resolved}
                minHeight={240}
              />
            )}

            {versions.length > 0 && (
              <div className="glass-surface-subtle rounded-2xl p-3.5 flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--wo-text-primary)] inline-flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#FF4E00]" />
                  Versiya tarixçəsi ({versions.length})
                </span>
                <div className="max-h-48 overflow-y-auto flex flex-col gap-1.5">
                  {versions.map((ver, idx) => (
                    <div
                      key={ver.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-black/15 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-[var(--wo-text-primary)]">
                          v{ver.versionNumber}
                        </span>{' '}
                        <span className="text-[var(--wo-text-muted)]">
                          · {ver.commitNote}
                        </span>
                      </div>
                      {idx > 0 && canWriteCode && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={rollingBackId === ver.id}
                          onClick={() => void handleRollbackVersion(selected.id, ver.id)}
                          leftIcon={<RotateCcw className="w-3 h-3" />}
                        >
                          Qayıt
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-2">
              {canEdit && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const item = selected;
                    setSelected(null);
                    openEdit(item);
                  }}
                  leftIcon={<Pencil className="w-4 h-4" />}
                >
                  Redaktə et
                </Button>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Qeydi silmək istəyirsiniz?"
        description={`"${deleteTarget?.title ?? ''}" sistemdən birdəfəlik silinəcək.`}
        confirmLabel="Sil"
      />
    </div>
  );
}
