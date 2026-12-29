import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmDialog,
  Drawer,
  GlassCard,
  Input,
  Modal,
  Select,
  Table,
  Tabs,
  Textarea,
  toast,
  type BadgeTone,
  type TableColumn,
} from '../../../components/ui';
import { useAudit } from '../../../lib/audit/useAudit';
import { onCloudHydrated } from '../../../lib/firebase/cloudEvents';
import { usePermission } from '../../../lib/rbac/usePermission';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { cn } from '../../../lib/utils/cn';
import { formatCurrencyAZN, formatDateAz } from '../../../lib/utils/format';
import {
  addProductCategoryToList,
  deleteProductCategoryFromList,
  filterProductsList,
  loadProductsState,
  renameProductCategoryInLists,
  saveProductsState,
} from '../services/productsStore';
import type {
  ProductCategoryItem,
  ProductRecordItem,
  ProductStatus,
} from '../types';

const STATUS_META: Record<ProductStatus, { label: string; tone: BadgeTone }> = {
  active: { label: 'Aktiv', tone: 'success' },
  pending: { label: 'Gözləmədə', tone: 'warning' },
  completed: { label: 'Tamamlandı', tone: 'info' },
  draft: { label: 'Qaralama', tone: 'neutral' },
};

export default function ProductsPage() {
  const activeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const { can } = usePermission();
  const { logAction } = useAudit();

  const canCreate = can('erp:create');
  const canEdit = can('erp:edit');
  const canDelete = can('erp:delete');

  const [categories, setCategories] = useState<ProductCategoryItem[]>(
    () => loadProductsState(activeOrgId).categories
  );
  const [records, setRecords] = useState<ProductRecordItem[]>(
    () => loadProductsState(activeOrgId).products
  );

  const loadedOrgRef = useRef(activeOrgId);

  // Sync when switching organization or after cloud hydration
  useEffect(() => {
    const reload = () => {
      const loaded = loadProductsState(activeOrgId);
      loadedOrgRef.current = activeOrgId;
      setCategories(loaded.categories);
      setRecords(loaded.products);
    };
    reload();
    setCategoryFilter('all');
    return onCloudHydrated(reload);
  }, [activeOrgId]);

  // Persist changes per organization (skip mismatched transient render on org switch)
  useEffect(() => {
    if (loadedOrgRef.current !== activeOrgId) return;
    saveProductsState(activeOrgId, { categories, products: records });
  }, [activeOrgId, categories, records]);

  // Inline "Məhsul Kateqoriyası əlavə et" state
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newCatError, setNewCatError] = useState('');

  // Category Edit / Delete modals
  const [editingCategory, setEditingCategory] =
    useState<ProductCategoryItem | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatDesc, setEditCatDesc] = useState('');
  const [editCatError, setEditCatError] = useState('');
  const [deleteCatTarget, setDeleteCatTarget] =
    useState<ProductCategoryItem | null>(null);

  // Product filters & modals
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRecordItem | null>(null);
  const [selected, setSelected] = useState<ProductRecordItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProductRecordItem | null>(
    null
  );

  // Product Form fields
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formCategory, setFormCategory] = useState(
    () => categories[0]?.name ?? 'Smartfon'
  );
  const [formStatus, setFormStatus] = useState<ProductStatus>('active');
  const [formAmount, setFormAmount] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState('');

  // Quick inline category creator inside Product Modal
  const [inlineModalCatOpen, setInlineModalCatOpen] = useState(false);
  const [inlineModalCatName, setInlineModalCatName] = useState('');
  const [inlineModalCatError, setInlineModalCatError] = useState('');

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of records) {
      map.set(r.category, (map.get(r.category) ?? 0) + 1);
    }
    return map;
  }, [records]);

  const filtered = useMemo(
    () => filterProductsList(records, { search, statusFilter, categoryFilter }),
    [records, search, statusFilter, categoryFilter]
  );

  const handleAddCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    const res = addProductCategoryToList(
      categories,
      activeOrgId,
      newCatName,
      newCatDesc
    );
    if (!res.ok) {
      setNewCatError(res.error);
      return;
    }
    setCategories(res.categories);
    setNewCatName('');
    setNewCatDesc('');
    setNewCatError('');
    logAction({
      module: 'products',
      action: 'create',
      target: res.created.name,
      details: 'Yeni məhsul kateqoriyası əlavə edildi.',
    });
    toast(`"${res.created.name}" kateqoriyası əlavə edildi`, 'success');
  };

  const handleQuickAddModalCategory = () => {
    if (!canCreate) return;
    const res = addProductCategoryToList(
      categories,
      activeOrgId,
      inlineModalCatName
    );
    if (!res.ok) {
      setInlineModalCatError(res.error);
      return;
    }
    setCategories(res.categories);
    setFormCategory(res.created.name);
    setInlineModalCatName('');
    setInlineModalCatError('');
    setInlineModalCatOpen(false);
    logAction({
      module: 'products',
      action: 'create',
      target: res.created.name,
      details: 'Məhsul formundan yeni kateqoriya yaradıldı.',
    });
    toast(`"${res.created.name}" kateqoriyası əlavə edildi`, 'success');
  };

  const openEditCategoryModal = (cat: ProductCategoryItem) => {
    setEditingCategory(cat);
    setEditCatName(cat.name);
    setEditCatDesc(cat.description);
    setEditCatError('');
  };

  const handleSaveCategoryEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory || !canEdit) return;
    const res = renameProductCategoryInLists(
      categories,
      records,
      editingCategory.id,
      editCatName,
      editCatDesc
    );
    if (!res.ok) {
      setEditCatError(res.error);
      return;
    }
    setCategories(res.categories);
    setRecords(res.products);
    if (categoryFilter === res.oldName) {
      setCategoryFilter(res.newName);
    }
    logAction({
      module: 'products',
      action: 'update',
      target: res.newName,
      details: `Məhsul kateqoriyası yeniləndi (${res.oldName} → ${res.newName}).`,
    });
    toast('Məhsul kateqoriyası yeniləndi', 'success');
    setEditingCategory(null);
  };

  const handleDeleteCategoryConfirm = () => {
    if (!deleteCatTarget) return;
    const res = deleteProductCategoryFromList(
      categories,
      records,
      deleteCatTarget.id
    );
    if (!res.ok) {
      toast(res.error, 'error');
      setDeleteCatTarget(null);
      return;
    }
    setCategories(res.categories);
    if (categoryFilter === res.removed.name) {
      setCategoryFilter('all');
    }
    logAction({
      module: 'products',
      action: 'delete',
      target: res.removed.name,
      severity: 'warning',
    });
    toast(`"${res.removed.name}" kateqoriyası silindi`, 'info');
    setDeleteCatTarget(null);
  };

  const openCreate = () => {
    setEditing(null);
    setFormTitle('');
    setFormSubtitle('');
    setFormCategory(
      categoryFilter !== 'all'
        ? categoryFilter
        : categories[0]?.name ?? 'Smartfon'
    );
    setFormStatus('active');
    setFormAmount('');
    setFormNotes('');
    setFormError('');
    setInlineModalCatOpen(false);
    setInlineModalCatName('');
    setInlineModalCatError('');
    setModalOpen(true);
  };

  const openEdit = (item: ProductRecordItem) => {
    setEditing(item);
    setFormTitle(item.title);
    setFormSubtitle(item.subtitle);
    setFormCategory(item.category);
    setFormStatus(item.status);
    setFormAmount(String(item.amount ?? 0));
    setFormNotes(item.notes ?? '');
    setFormError('');
    setInlineModalCatOpen(false);
    setInlineModalCatName('');
    setInlineModalCatError('');
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formTitle.trim().length < 2) {
      setFormError('Ad sahəsi ən azı 2 simvol olmalıdır');
      return;
    }
    const parsedAmount = Number(formAmount) || 0;

    if (editing) {
      setRecords((prev) =>
        prev.map((r) =>
          r.id === editing.id
            ? {
                ...r,
                title: formTitle.trim(),
                subtitle: formSubtitle.trim() || 'Məlumat yeniləndi',
                category: formCategory,
                status: formStatus,
                amount: parsedAmount,
                notes: formNotes.trim(),
                updatedAt: new Date().toISOString(),
              }
            : r
        )
      );
      logAction({
        module: 'products',
        action: 'update',
        target: formTitle.trim(),
        details: 'Məhsul məlumatları yeniləndi.',
      });
      toast('Məhsul yeniləndi', 'success');
    } else {
      const created: ProductRecordItem = {
        id: `products-${Date.now()}`,
        organizationId: activeOrgId,
        title: formTitle.trim(),
        subtitle: formSubtitle.trim() || formCategory || 'Yeni məhsul',
        category: formCategory,
        status: formStatus,
        amount: parsedAmount,
        notes: formNotes.trim(),
        updatedAt: new Date().toISOString(),
      };
      setRecords((prev) => [created, ...prev]);
      logAction({
        module: 'products',
        action: 'create',
        target: created.title,
        details: 'Yeni məhsul yaradıldı.',
      });
      toast('Yeni məhsul əlavə edildi', 'success');
    }
    setModalOpen(false);
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    setRecords((prev) => prev.filter((r) => r.id !== deleteTarget.id));
    logAction({
      module: 'products',
      action: 'delete',
      target: deleteTarget.title,
      severity: 'warning',
    });
    toast(`"${deleteTarget.title}" silindi`, 'info');
    if (selected?.id === deleteTarget.id) setSelected(null);
    setDeleteTarget(null);
  };

  const columns: TableColumn<ProductRecordItem>[] = [
    {
      key: 'title',
      header: 'Məhsul',
      sortable: true,
      sortAccessor: (r) => r.title,
      render: (r) => (
        <div className="flex flex-col min-w-0">
          <span className="font-semibold text-[var(--wo-text-primary)] truncate">
            {r.title}
          </span>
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
        <span className="text-xs text-[var(--wo-text-secondary)]">
          {r.category}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Məbləğ',
      align: 'right',
      sortable: true,
      sortAccessor: (r) => r.amount ?? 0,
      render: (r) => (
        <span className="font-bold tabular-nums text-[var(--wo-text-primary)]">
          {formatCurrencyAZN(r.amount ?? 0)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortAccessor: (r) => r.status,
      render: (r) => (
        <Badge tone={STATUS_META[r.status].tone}>
          {STATUS_META[r.status].label}
        </Badge>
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
            onClick={() => setSelected(r)}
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

  const categorySelectOptions = useMemo(() => {
    const names = new Set(categories.map((c) => c.name));
    if (formCategory && !names.has(formCategory)) {
      names.add(formCategory);
    }
    return Array.from(names).map((n) => ({ value: n, label: n }));
  }, [categories, formCategory]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Məhsullar və Anbar
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Anbar qalıqları, SKU izləmə və kritik stok bildirişləri
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {canCreate && (
            <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
              Yeni məhsul
            </Button>
          )}
        </div>
      </div>

      {/* Məhsul Kateqoriyaları bölməsi */}
      <GlassCard data-testid="product-categories-section">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#FF4E00]/15 text-[#FF4E00] flex items-center justify-center shrink-0">
                <Tag className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
                  Məhsul Kateqoriyaları
                </h2>
                <p className="text-xs text-[var(--wo-text-muted)]">
                  Məhsulları qruplaşdırmaq üçün yeni kateqoriya yaradın və ya süzgəcdən istifadə edin
                </p>
              </div>
            </div>
            <Badge tone="neutral">{categories.length} kateqoriya</Badge>
          </div>

          {canCreate && (
            <form
              onSubmit={handleAddCategorySubmit}
              className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-start p-3.5 rounded-2xl border border-[var(--wo-glass-border)] bg-[var(--wo-surface-subtle)]"
            >
              <Input
                value={newCatName}
                onChange={(e) => {
                  setNewCatName(e.target.value);
                  setNewCatError('');
                }}
                error={newCatError}
                placeholder="Yeni məhsul kateqoriyası adı (məs. Planşetlər)"
                aria-label="Yeni məhsul kateqoriyası adı"
              />
              <Input
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Qısa təsvir (istəyə bağlı)"
                aria-label="Məhsul kateqoriyası təsviri"
              />
              <Button
                type="submit"
                leftIcon={<FolderPlus className="w-4 h-4" />}
                className="w-full md:w-auto"
              >
                Kateqoriya əlavə et
              </Button>
            </form>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={cn(
                'px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer inline-flex items-center gap-2',
                categoryFilter === 'all'
                  ? 'bg-[#FF4E00] text-white border-[#FF4E00]'
                  : 'border-[var(--wo-glass-border)] bg-[var(--wo-surface-subtle)] text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
              )}
            >
              <span>Bütün kateqoriyalar</span>
              <span className="opacity-80 tabular-nums">({records.length})</span>
            </button>

            {categories.map((cat) => {
              const count = categoryCounts.get(cat.name) ?? 0;
              const isSelected = categoryFilter === cat.name;
              return (
                <div
                  key={cat.id}
                  className={cn(
                    'inline-flex items-center rounded-xl border transition-colors',
                    isSelected
                      ? 'border-[#FF4E00] bg-[#FF4E00]/15'
                      : 'border-[var(--wo-glass-border)] bg-[var(--wo-surface-subtle)]'
                  )}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setCategoryFilter(isSelected ? 'all' : cat.name)
                    }
                    className={cn(
                      'px-3 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5',
                      isSelected
                        ? 'text-[#FF4E00]'
                        : 'text-[var(--wo-text-primary)]'
                    )}
                    title={cat.description || cat.name}
                  >
                    <span>{cat.name}</span>
                    <span className="text-[11px] opacity-70 tabular-nums">
                      ({count})
                    </span>
                  </button>
                  {(canEdit || canDelete) && (
                    <div className="inline-flex items-center pr-1.5 gap-0.5 border-l border-[var(--wo-glass-border)] pl-1">
                      {canEdit && (
                        <button
                          type="button"
                          aria-label={`${cat.name} kateqoriyasını redaktə et`}
                          onClick={() => openEditCategoryModal(cat)}
                          className="p-1 rounded-lg text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          aria-label={`${cat.name} kateqoriyasını sil`}
                          onClick={() => setDeleteCatTarget(cat)}
                          className="p-1 rounded-lg text-[var(--wo-text-muted)] hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </GlassCard>

      {/* Məhsullar cədvəli */}
      <GlassCard>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:max-w-md">
            <div className="flex-1 min-w-[200px]">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Məhsul üzrə axtar..."
                leftIcon={<Search className="w-4 h-4" />}
                aria-label="Məhsul üzrə axtar"
              />
            </div>
            {categoryFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className="px-2.5 py-2 rounded-xl text-xs font-semibold border border-[#FF4E00]/40 bg-[#FF4E00]/12 text-[#FF4E00] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Kateqoriya: {categoryFilter}</span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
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

        <Table
          data={filtered}
          columns={columns}
          rowKey={(r) => r.id}
          onRowClick={(r) => setSelected(r)}
          emptyAction={
            canCreate ? (
              <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
                İlk məhsulu yarat
              </Button>
            ) : undefined
          }
        />
      </GlassCard>

      {/* Create / Edit Product Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Məhsul redaktə et' : 'Yeni məhsul'}
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            label="Ad / Başlıq"
            required
            value={formTitle}
            onChange={(e) => {
              setFormTitle(e.target.value);
              setFormError('');
            }}
            error={formError}
            placeholder="Məs. iPhone 15 Pro 256GB (Qalıq: 2 ədəd)"
          />
          <Input
            label="Qısa izah"
            value={formSubtitle}
            onChange={(e) => setFormSubtitle(e.target.value)}
            placeholder="SKU kodu, anbar və ya stok məlumatı"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--wo-text-secondary)]">
                  Kateqoriya
                </span>
                {canCreate && (
                  <button
                    type="button"
                    onClick={() => {
                      setInlineModalCatOpen((p) => !p);
                      setInlineModalCatError('');
                    }}
                    className="text-[11px] font-bold text-[#FF4E00] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Yeni kateqoriya
                  </button>
                )}
              </div>
              <Select
                aria-label="Kateqoriya"
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                options={categorySelectOptions}
              />
            </div>

            <Select
              label="Status"
              value={formStatus}
              onChange={(e) => setFormStatus(e.target.value as ProductStatus)}
              options={[
                { value: 'active', label: 'Aktiv' },
                { value: 'pending', label: 'Gözləmədə' },
                { value: 'completed', label: 'Tamamlandı' },
                { value: 'draft', label: 'Qaralama' },
              ]}
            />
          </div>

          {inlineModalCatOpen && canCreate && (
            <div className="p-3 rounded-xl border border-[#FF4E00]/35 bg-[#FF4E00]/8 flex flex-col sm:flex-row items-start sm:items-end gap-2">
              <div className="flex-1 w-full">
                <Input
                  label="Yeni məhsul kateqoriyası adı"
                  value={inlineModalCatName}
                  onChange={(e) => {
                    setInlineModalCatName(e.target.value);
                    setInlineModalCatError('');
                  }}
                  error={inlineModalCatError}
                  placeholder="Məs. Aksesuarlar"
                />
              </div>
              <Button
                type="button"
                size="sm"
                onClick={handleQuickAddModalCategory}
              >
                Əlavə et
              </Button>
            </div>
          )}

          <Input
            label="Məbləğ (₼)"
            type="number"
            min="0"
            step="0.01"
            value={formAmount}
            onChange={(e) => setFormAmount(e.target.value)}
            placeholder="0.00"
          />

          <Textarea
            label="Əlavə qeydlər"
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
            placeholder="İstəyə bağlı qeyd..."
          />

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setModalOpen(false)}
            >
              Ləğv et
            </Button>
            <Button type="submit">Yadda saxla</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Product Category Modal */}
      <Modal
        open={Boolean(editingCategory)}
        onClose={() => setEditingCategory(null)}
        title="Məhsul kateqoriyasını redaktə et"
        size="sm"
      >
        <form onSubmit={handleSaveCategoryEdit} className="flex flex-col gap-4">
          <Input
            label="Kateqoriya adı"
            required
            value={editCatName}
            onChange={(e) => {
              setEditCatName(e.target.value);
              setEditCatError('');
            }}
            error={editCatError}
          />
          <Input
            label="Qısa təsvir"
            value={editCatDesc}
            onChange={(e) => setEditCatDesc(e.target.value)}
            placeholder="İstəyə bağlı izah..."
          />
          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEditingCategory(null)}
            >
              Ləğv et
            </Button>
            <Button type="submit">Yadda saxla</Button>
          </div>
        </form>
      </Modal>

      {/* Product Detail Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title}
        subtitle={selected?.category}
      >
        {selected && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <Badge tone={STATUS_META[selected.status].tone}>
                {STATUS_META[selected.status].label}
              </Badge>
              <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
                {formatDateAz(selected.updatedAt)}
              </span>
            </div>
            <div className="glass-surface-subtle rounded-2xl p-4 space-y-3 text-sm">
              <div>
                <span className="text-xs text-[var(--wo-text-muted)] block">
                  Təsvir
                </span>
                <span className="font-medium text-[var(--wo-text-primary)]">
                  {selected.subtitle}
                </span>
              </div>
              <div>
                <span className="text-xs text-[var(--wo-text-muted)] block">
                  Məbləğ
                </span>
                <span className="text-lg font-bold text-[#FF4E00] tabular-nums">
                  {formatCurrencyAZN(selected.amount ?? 0)}
                </span>
              </div>
              {selected.notes && (
                <div>
                  <span className="text-xs text-[var(--wo-text-muted)] block">
                    Qeydlər
                  </span>
                  <p className="text-[var(--wo-text-secondary)] mt-0.5 leading-relaxed">
                    {selected.notes}
                  </p>
                </div>
              )}
            </div>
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

      <ConfirmDialog
        open={Boolean(deleteCatTarget)}
        onClose={() => setDeleteCatTarget(null)}
        onConfirm={handleDeleteCategoryConfirm}
        title="Kateqoriyanı silmək istəyirsiniz?"
        description={`"${deleteCatTarget?.name ?? ''}" məhsul kateqoriyası silinəcək.`}
        confirmLabel="Sil"
      />
    </div>
  );
}
