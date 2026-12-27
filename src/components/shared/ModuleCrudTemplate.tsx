import { useMemo, useState } from 'react';
import { Plus, Search, Eye, Pencil, Trash2 } from 'lucide-react';
import { useAuthStore } from '../../lib/store/useAuthStore';
import { useAudit } from '../../lib/audit/useAudit';
import { usePermission } from '../../lib/rbac/usePermission';
import { formatCurrencyAZN, formatDateAz } from '../../lib/utils/format';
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
} from '../ui';

export interface GenericRecordItem {
  id: string;
  organizationId: string;
  title: string;
  subtitle: string;
  category: string;
  status: 'active' | 'pending' | 'completed' | 'draft';
  metricLabel?: string;
  amount?: number;
  updatedAt: string;
  notes?: string;
}

export interface ModuleCrudTemplateProps {
  moduleId: string;
  title: string;
  description: string;
  entityLabel: string;
  permissionScope: string;
  seedItems: Omit<GenericRecordItem, 'organizationId'>[];
  categories: string[];
  showAmount?: boolean;
  extraHeaderAction?: React.ReactNode;
}

const STATUS_META: Record<GenericRecordItem['status'], { label: string; tone: BadgeTone }> = {
  active: { label: 'Aktiv', tone: 'success' },
  pending: { label: 'Gözləmədə', tone: 'warning' },
  completed: { label: 'Tamamlandı', tone: 'info' },
  draft: { label: 'Qaralama', tone: 'neutral' },
};

export function ModuleCrudTemplate({
  moduleId,
  title,
  description,
  entityLabel,
  permissionScope,
  seedItems,
  categories,
  showAmount = false,
  extraHeaderAction,
}: ModuleCrudTemplateProps) {
  const activeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const { can } = usePermission();
  const { logAction } = useAudit();

  const [records, setRecords] = useState<GenericRecordItem[]>(() =>
    seedItems.map((item) => ({ ...item, organizationId: activeOrgId }))
  );
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<GenericRecordItem | null>(null);
  const [selected, setSelected] = useState<GenericRecordItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GenericRecordItem | null>(null);

  // Form fields
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formCategory, setFormCategory] = useState(categories[0] ?? 'Ümumi');
  const [formStatus, setFormStatus] = useState<GenericRecordItem['status']>('active');
  const [formAmount, setFormAmount] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState('');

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
    setFormCategory(categories[0] ?? 'Ümumi');
    setFormStatus('active');
    setFormAmount('');
    setFormNotes('');
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (item: GenericRecordItem) => {
    setEditing(item);
    setFormTitle(item.title);
    setFormSubtitle(item.subtitle);
    setFormCategory(item.category);
    setFormStatus(item.status);
    setFormAmount(item.amount !== undefined ? String(item.amount) : '');
    setFormNotes(item.notes ?? '');
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formTitle.trim().length < 2) {
      setFormError('Ad sahəsi ən azı 2 simvol olmalıdır');
      return;
    }
    const parsedAmount = showAmount ? Number(formAmount) || 0 : undefined;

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
        module: moduleId,
        action: 'update',
        target: formTitle.trim(),
        details: `${entityLabel} məlumatları yeniləndi.`,
      });
      toast(`${entityLabel} yeniləndi`, 'success');
    } else {
      const created: GenericRecordItem = {
        id: `${moduleId}-${Date.now()}`,
        organizationId: activeOrgId,
        title: formTitle.trim(),
        subtitle: formSubtitle.trim() || categories[0] || 'Yeni qeyd',
        category: formCategory,
        status: formStatus,
        amount: parsedAmount,
        notes: formNotes.trim(),
        updatedAt: new Date().toISOString(),
      };
      setRecords((prev) => [created, ...prev]);
      logAction({
        module: moduleId,
        action: 'create',
        target: created.title,
        details: `Yeni ${entityLabel.toLocaleLowerCase('az')} yaradıldı.`,
      });
      toast(`Yeni ${entityLabel.toLocaleLowerCase('az')} əlavə edildi`, 'success');
    }
    setModalOpen(false);
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    setRecords((prev) => prev.filter((r) => r.id !== deleteTarget.id));
    logAction({
      module: moduleId,
      action: 'delete',
      target: deleteTarget.title,
      severity: 'warning',
    });
    toast(`"${deleteTarget.title}" silindi`, 'info');
    if (selected?.id === deleteTarget.id) setSelected(null);
    setDeleteTarget(null);
  };

  const columns: TableColumn<GenericRecordItem>[] = [
    {
      key: 'title',
      header: entityLabel,
      sortable: true,
      sortAccessor: (r) => r.title,
      render: (r) => (
        <div className="flex flex-col min-w-0">
          <span className="font-semibold text-[var(--wo-text-primary)] truncate">{r.title}</span>
          <span className="text-xs text-[var(--wo-text-muted)] truncate">{r.subtitle}</span>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Kateqoriya',
      sortable: true,
      sortAccessor: (r) => r.category,
      render: (r) => <span className="text-xs text-[var(--wo-text-secondary)]">{r.category}</span>,
    },
    ...(showAmount
      ? [
          {
            key: 'amount',
            header: 'Məbləğ',
            align: 'right' as const,
            sortable: true,
            sortAccessor: (r: GenericRecordItem) => r.amount ?? 0,
            render: (r: GenericRecordItem) => (
              <span className="font-bold tabular-nums text-[var(--wo-text-primary)]">
                {formatCurrencyAZN(r.amount ?? 0)}
              </span>
            ),
          },
        ]
      : []),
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
            onClick={() => setSelected(r)}
          >
            <Eye className="w-4 h-4" />
          </Button>
          {can(`${permissionScope}:edit`) && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${r.title} redaktə et`}
              onClick={() => openEdit(r)}
            >
              <Pencil className="w-4 h-4" />
            </Button>
          )}
          {can(`${permissionScope}:delete`) && (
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
            {title}
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">{description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {extraHeaderAction}
          {can(`${permissionScope}:create`) && (
            <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
              Yeni {entityLabel.toLocaleLowerCase('az')}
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
              placeholder={`${entityLabel} üzrə axtar...`}
              leftIcon={<Search className="w-4 h-4" />}
              aria-label={`${entityLabel} üzrə axtar`}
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

        <Table
          data={filtered}
          columns={columns}
          rowKey={(r) => r.id}
          onRowClick={(r) => setSelected(r)}
          emptyAction={
            can(`${permissionScope}:create`) ? (
              <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
                İlk qeydi yarat
              </Button>
            ) : undefined
          }
        />
      </GlassCard>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `${entityLabel} redaktə et` : `Yeni ${entityLabel.toLocaleLowerCase('az')}`}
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
            placeholder={`Məs. ${seedItems[0]?.title ?? 'Yeni qeyd'}`}
          />
          <Input
            label="Qısa izah"
            value={formSubtitle}
            onChange={(e) => setFormSubtitle(e.target.value)}
            placeholder="Əsas məlumat və ya məsul şəxs"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Kateqoriya"
              value={formCategory}
              onChange={(e) => setFormCategory(e.target.value)}
              options={categories.map((c) => ({ value: c, label: c }))}
            />
            <Select
              label="Status"
              value={formStatus}
              onChange={(e) => setFormStatus(e.target.value as GenericRecordItem['status'])}
              options={[
                { value: 'active', label: 'Aktiv' },
                { value: 'pending', label: 'Gözləmədə' },
                { value: 'completed', label: 'Tamamlandı' },
                { value: 'draft', label: 'Qaralama' },
              ]}
            />
          </div>
          {showAmount && (
            <Input
              label="Məbləğ (₼)"
              type="number"
              min="0"
              step="0.01"
              value={formAmount}
              onChange={(e) => setFormAmount(e.target.value)}
              placeholder="0.00"
            />
          )}
          <Textarea
            label="Əlavə qeydlər"
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
            placeholder="İstəyə bağlı qeyd..."
          />
          <div className="flex items-center justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Ləğv et
            </Button>
            <Button type="submit">Yadda saxla</Button>
          </div>
        </form>
      </Modal>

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
                <span className="text-xs text-[var(--wo-text-muted)] block">Təsvir</span>
                <span className="font-medium text-[var(--wo-text-primary)]">
                  {selected.subtitle}
                </span>
              </div>
              {showAmount && (
                <div>
                  <span className="text-xs text-[var(--wo-text-muted)] block">Məbləğ</span>
                  <span className="text-lg font-bold text-[#FF4E00] tabular-nums">
                    {formatCurrencyAZN(selected.amount ?? 0)}
                  </span>
                </div>
              )}
              {selected.notes && (
                <div>
                  <span className="text-xs text-[var(--wo-text-muted)] block">Qeydlər</span>
                  <p className="text-[var(--wo-text-secondary)] mt-0.5 leading-relaxed">
                    {selected.notes}
                  </p>
                </div>
              )}
            </div>
            <div className="flex gap-2">
              {can(`${permissionScope}:edit`) && (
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
