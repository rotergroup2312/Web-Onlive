import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Plus,
  Search,
  Mail,
  Phone,
  MapPin,
  Building2,
  Eye,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { useAudit } from '../../../lib/audit/useAudit';
import { Can, usePermission } from '../../../lib/rbac/usePermission';
import { formatCurrencyAZN, formatDateAz, getInitials } from '../../../lib/utils/format';
import { useCustomersStore } from '../services/customersStore';
import type { CustomerRecord } from '../types';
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
  type TableColumn,
} from '../../../components/ui';

const customerSchema = z.object({
  fullName: z.string().min(3, 'Ad və soyad ən azı 3 simvol olmalıdır'),
  company: z.string().optional(),
  email: z.string().email('Düzgün e-poçt ünvanı daxil edin'),
  phone: z.string().min(9, 'Düzgün telefon nömrəsi daxil edin (məs. +994 50 123 45 67)'),
  city: z.string().min(2, 'Şəhər adı daxil edilməlidir'),
  segment: z.enum(['vip', 'corporate', 'retail']),
  status: z.enum(['active', 'inactive', 'lead']),
  notes: z.string().optional(),
});

type CustomerFormValues = z.infer<typeof customerSchema>;

const STATUS_META = {
  active: { label: 'Aktiv', tone: 'success' as const },
  lead: { label: 'Potensial', tone: 'warning' as const },
  inactive: { label: 'Passiv', tone: 'neutral' as const },
};

const SEGMENT_LABELS = {
  vip: 'VIP',
  corporate: 'Korporativ',
  retail: 'Fərdi',
};

export default function CustomersPage() {
  const activeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const allCustomers = useCustomersStore((s) => s.customers);
  const addCustomer = useCustomersStore((s) => s.addCustomer);
  const updateCustomer = useCustomersStore((s) => s.updateCustomer);
  const deleteCustomer = useCustomersStore((s) => s.deleteCustomer);
  const { can } = usePermission();
  const { logAction } = useAudit();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerRecord | null>(null);
  const [selected, setSelected] = useState<CustomerRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomerRecord | null>(null);

  const tenantCustomers = useMemo(
    () => allCustomers.filter((c) => c.organizationId === activeOrgId),
    [allCustomers, activeOrgId]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('az');
    return tenantCustomers.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.fullName.toLocaleLowerCase('az').includes(q) ||
        (c.company ?? '').toLocaleLowerCase('az').includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.city.toLocaleLowerCase('az').includes(q)
      );
    });
  }, [tenantCustomers, search, statusFilter]);

  const totalRevenue = useMemo(
    () => tenantCustomers.reduce((sum, c) => sum + c.totalSpent, 0),
    [tenantCustomers]
  );

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      fullName: '',
      company: '',
      email: '',
      phone: '+994 ',
      city: 'Bakı',
      segment: 'corporate',
      status: 'active',
      notes: '',
    },
  });

  const openCreate = () => {
    setEditing(null);
    reset({
      fullName: '',
      company: '',
      email: '',
      phone: '+994 ',
      city: 'Bakı',
      segment: 'corporate',
      status: 'active',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (customer: CustomerRecord) => {
    setEditing(customer);
    reset({
      fullName: customer.fullName,
      company: customer.company ?? '',
      email: customer.email,
      phone: customer.phone,
      city: customer.city,
      segment: customer.segment,
      status: customer.status,
      notes: customer.notes ?? '',
    });
    setModalOpen(true);
  };

  const onSubmit = (values: CustomerFormValues) => {
    if (editing) {
      updateCustomer(editing.id, values);
      logAction({
        module: 'customers',
        action: 'update',
        target: values.fullName,
        details: 'Müştəri məlumatları yeniləndi.',
      });
      toast('Müştəri məlumatları yeniləndi', 'success');
    } else {
      addCustomer({ ...values, organizationId: activeOrgId });
      logAction({
        module: 'customers',
        action: 'create',
        target: values.fullName,
        details: 'Yeni müştəri kartı yaradıldı.',
      });
      toast(`"${values.fullName}" müştəri bazasına əlavə edildi`, 'success');
    }
    setModalOpen(false);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    deleteCustomer(deleteTarget.id);
    logAction({
      module: 'customers',
      action: 'delete',
      target: deleteTarget.fullName,
      severity: 'warning',
    });
    toast(`"${deleteTarget.fullName}" silindi`, 'info');
    if (selected?.id === deleteTarget.id) setSelected(null);
    setDeleteTarget(null);
  };

  const columns: TableColumn<CustomerRecord>[] = [
    {
      key: 'fullName',
      header: 'Müştəri',
      sortable: true,
      sortAccessor: (c) => c.fullName,
      render: (c) => (
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-[#FF4E00]/15 text-[#FF4E00] font-bold text-xs flex items-center justify-center shrink-0">
            {getInitials(c.fullName)}
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-[var(--wo-text-primary)] truncate">{c.fullName}</p>
            <p className="text-xs text-[var(--wo-text-muted)] truncate">
              {c.company || c.email}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Əlaqə',
      render: (c) => (
        <div className="flex flex-col text-xs">
          <span className="text-[var(--wo-text-primary)] tabular-nums">{c.phone}</span>
          <span className="text-[var(--wo-text-muted)]">{c.city}</span>
        </div>
      ),
    },
    {
      key: 'segment',
      header: 'Seqment',
      sortable: true,
      sortAccessor: (c) => c.segment,
      render: (c) => (
        <span className="text-xs font-semibold text-[var(--wo-text-secondary)]">
          {SEGMENT_LABELS[c.segment]}
        </span>
      ),
    },
    {
      key: 'totalSpent',
      header: 'Ümumi dövriyyə',
      align: 'right',
      sortable: true,
      sortAccessor: (c) => c.totalSpent,
      render: (c) => (
        <div className="text-right tabular-nums">
          <p className="font-bold text-[var(--wo-text-primary)]">
            {formatCurrencyAZN(c.totalSpent)}
          </p>
          <p className="text-[11px] text-[var(--wo-text-muted)]">{c.ordersCount} sifariş</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortAccessor: (c) => c.status,
      render: (c) => (
        <Badge tone={STATUS_META[c.status].tone}>{STATUS_META[c.status].label}</Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Əməliyyatlar',
      align: 'right',
      render: (c) => (
        <div
          className="inline-flex items-center justify-end gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${c.fullName} ətraflı bax`}
            onClick={() => setSelected(c)}
          >
            <Eye className="w-4 h-4" />
          </Button>
          <Can permission="erp:edit">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${c.fullName} redaktə et`}
              onClick={() => openEdit(c)}
            >
              <Pencil className="w-4 h-4" />
            </Button>
          </Can>
          <Can permission="erp:delete">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${c.fullName} sil`}
              onClick={() => setDeleteTarget(c)}
            >
              <Trash2 className="w-4 h-4 text-red-500" />
            </Button>
          </Can>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Müştərilər
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Müştəri bazası, seqmentasiya və ümumi dövriyyə izlənməsi
          </p>
        </div>
        <Can permission="erp:create">
          <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
            Yeni müştəri
          </Button>
        </Can>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard padding="sm" className="flex flex-col gap-1">
          <span className="text-xs text-[var(--wo-text-muted)]">Cəmi müştəri</span>
          <span className="text-2xl font-bold tabular-nums text-[var(--wo-text-primary)]">
            {tenantCustomers.length}
          </span>
        </GlassCard>
        <GlassCard padding="sm" className="flex flex-col gap-1">
          <span className="text-xs text-[var(--wo-text-muted)]">Aktiv müştərilər</span>
          <span className="text-2xl font-bold tabular-nums text-emerald-500">
            {tenantCustomers.filter((c) => c.status === 'active').length}
          </span>
        </GlassCard>
        <GlassCard padding="sm" className="flex flex-col gap-1">
          <span className="text-xs text-[var(--wo-text-muted)]">Cəmi müştəri dövriyyəsi</span>
          <span className="text-2xl font-bold tabular-nums text-[#FF4E00]">
            {formatCurrencyAZN(totalRevenue)}
          </span>
        </GlassCard>
      </div>

      {/* Main Table */}
      <GlassCard>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div className="w-full lg:max-w-sm">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ad, şirkət, telefon və ya şəhər axtar..."
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Müştəri axtar"
            />
          </div>
          <Tabs
            activeId={statusFilter}
            onChange={setStatusFilter}
            items={[
              { id: 'all', label: 'Hamısı', count: tenantCustomers.length },
              {
                id: 'active',
                label: 'Aktiv',
                count: tenantCustomers.filter((c) => c.status === 'active').length,
              },
              {
                id: 'lead',
                label: 'Potensial',
                count: tenantCustomers.filter((c) => c.status === 'lead').length,
              },
              {
                id: 'inactive',
                label: 'Passiv',
                count: tenantCustomers.filter((c) => c.status === 'inactive').length,
              },
            ]}
          />
        </div>

        <Table
          data={filtered}
          columns={columns}
          rowKey={(c) => c.id}
          pageSize={6}
          onRowClick={(c) => setSelected(c)}
          emptyAction={
            can('erp:create') ? (
              <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
                Yeni müştəri əlavə et
              </Button>
            ) : undefined
          }
        />
      </GlassCard>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Müştərini redaktə et' : 'Yeni müştəri yarat'}
        description="Bütün məcburi sahələri Azərbaycan biznes standartlarına uyğun doldurun."
        size="lg"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Ad və soyad"
              required
              placeholder="Məs. Orxan Vəliyev"
              error={errors.fullName?.message}
              {...register('fullName')}
            />
            <Input
              label="Şirkət / Qurum"
              placeholder="Məs. Xəzər Group MMC"
              error={errors.company?.message}
              {...register('company')}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="E-poçt ünvanı"
              type="email"
              required
              placeholder="orxan@sirket.az"
              error={errors.email?.message}
              {...register('email')}
            />
            <Input
              label="Telefon"
              required
              placeholder="+994 50 123 45 67"
              error={errors.phone?.message}
              {...register('phone')}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label="Şəhər"
              required
              error={errors.city?.message}
              {...register('city')}
            />
            <Select
              label="Seqment"
              options={[
                { value: 'vip', label: 'VIP' },
                { value: 'corporate', label: 'Korporativ' },
                { value: 'retail', label: 'Fərdi' },
              ]}
              {...register('segment')}
            />
            <Select
              label="Status"
              options={[
                { value: 'active', label: 'Aktiv' },
                { value: 'lead', label: 'Potensial' },
                { value: 'inactive', label: 'Passiv' },
              ]}
              {...register('status')}
            />
          </div>
          <Textarea
            label="Müştəri qeydləri"
            placeholder="Müqavilə şərtləri və ya əlavə məlumat..."
            {...register('notes')}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Ləğv et
            </Button>
            <Button type="submit">Yadda saxla</Button>
          </div>
        </form>
      </Modal>

      {/* Customer Detail Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.fullName}
        subtitle={selected?.company || selected?.email}
      >
        {selected && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <Badge tone={STATUS_META[selected.status].tone}>
                {STATUS_META[selected.status].label}
              </Badge>
              <span className="text-xs text-[var(--wo-text-muted)]">
                Seqment: <strong className="text-[var(--wo-text-primary)]">{SEGMENT_LABELS[selected.segment]}</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="glass-surface-subtle rounded-2xl p-3.5">
                <span className="text-[11px] text-[var(--wo-text-muted)]">Ümumi xərcləmə</span>
                <p className="text-lg font-bold text-[#FF4E00] tabular-nums mt-0.5">
                  {formatCurrencyAZN(selected.totalSpent)}
                </p>
              </div>
              <div className="glass-surface-subtle rounded-2xl p-3.5">
                <span className="text-[11px] text-[var(--wo-text-muted)]">Sifariş sayı</span>
                <p className="text-lg font-bold text-[var(--wo-text-primary)] tabular-nums mt-0.5">
                  {selected.ordersCount} ədəd
                </p>
              </div>
            </div>

            <div className="glass-surface-subtle rounded-2xl p-4 flex flex-col gap-3 text-sm">
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[#FF4E00] shrink-0" />
                <span className="truncate">{selected.email}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-[#FF4E00] shrink-0" />
                <span className="tabular-nums">{selected.phone}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <MapPin className="w-4 h-4 text-[#FF4E00] shrink-0" />
                <span>{selected.city}</span>
              </div>
              {selected.company && (
                <div className="flex items-center gap-2.5">
                  <Building2 className="w-4 h-4 text-[#FF4E00] shrink-0" />
                  <span>{selected.company}</span>
                </div>
              )}
              <div className="pt-2 border-t border-[var(--wo-glass-border)] text-xs text-[var(--wo-text-muted)]">
                Qeydiyyat tarixi: {formatDateAz(selected.createdAt, 'dd MMM yyyy')}
              </div>
            </div>

            {selected.notes && (
              <div className="glass-surface-subtle rounded-2xl p-4">
                <span className="text-xs font-bold text-[var(--wo-text-muted)] block mb-1">
                  Qeydlər
                </span>
                <p className="text-sm text-[var(--wo-text-secondary)] leading-relaxed">
                  {selected.notes}
                </p>
              </div>
            )}

            <Can permission="erp:edit">
              <Button
                variant="secondary"
                onClick={() => {
                  const target = selected;
                  setSelected(null);
                  openEdit(target);
                }}
                leftIcon={<Pencil className="w-4 h-4" />}
              >
                Məlumatları redaktə et
              </Button>
            </Can>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Müştərini silmək istəyirsiniz?"
        description={`"${deleteTarget?.fullName ?? ''}" müştəri bazasından silinəcək.`}
        confirmLabel="Sil"
      />
    </div>
  );
}
