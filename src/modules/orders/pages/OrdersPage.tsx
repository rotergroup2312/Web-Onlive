import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Search, Eye, Trash2, Phone, CreditCard } from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { useAudit } from '../../../lib/audit/useAudit';
import { Can } from '../../../lib/rbac/usePermission';
import { formatCurrencyAZN, formatDateAz } from '../../../lib/utils/format';
import { useOrdersStore } from '../services/ordersStore';
import type { OrderRecord, OrderStatus } from '../types';
import {
  Badge,
  Button,
  ConfirmDialog,
  Drawer,
  GlassCard,
  Input,
  Modal,
  Select,
  Stepper,
  Table,
  Tabs,
  Textarea,
  toast,
  type TableColumn,
} from '../../../components/ui';

const orderSchema = z.object({
  customerName: z.string().min(3, 'Sifarişçi adı ən azı 3 simvol olmalıdır'),
  customerPhone: z.string().min(9, 'Düzgün telefon nömrəsi daxil edin'),
  itemName: z.string().min(2, 'Məhsul və ya xidmət adı daxil edilməlidir'),
  quantity: z.coerce.number().min(1, 'Say ən azı 1 olmalıdır'),
  unitPrice: z.coerce.number().min(1, 'Qiymət 0-dan böyük olmalıdır'),
  channel: z.enum(['website', 'whatsapp', 'pos', 'corporate']),
  paymentMethod: z.enum(['Kart', 'Nağd', 'Köçürmə']),
  notes: z.string().optional(),
});

type OrderFormValues = z.infer<typeof orderSchema>;

const STATUS_META: Record<OrderStatus, { label: string; tone: 'warning' | 'brand' | 'success' | 'danger' }> = {
  pending: { label: 'Gözləmədə', tone: 'warning' },
  processing: { label: 'İcrada', tone: 'brand' },
  completed: { label: 'Tamamlandı', tone: 'success' },
  cancelled: { label: 'Ləğv edildi', tone: 'danger' },
};

const CHANNEL_LABEL = {
  website: 'Veb Sayt',
  whatsapp: 'WhatsApp',
  pos: 'Kassa (POS)',
  corporate: 'Korporativ',
};

const STEPPER_STEPS = [
  { id: 'pending', label: 'Gözləmədə' },
  { id: 'processing', label: 'İcrada' },
  { id: 'completed', label: 'Tamamlandı' },
];

export default function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const allOrders = useOrdersStore((s) => s.orders);
  const addOrder = useOrdersStore((s) => s.addOrder);
  const updateOrderStatus = useOrdersStore((s) => s.updateOrderStatus);
  const deleteOrder = useOrdersStore((s) => s.deleteOrder);
  const { logAction } = useAudit();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OrderRecord | null>(null);

  const tenantOrders = useMemo(
    () => allOrders.filter((o) => o.organizationId === activeOrgId),
    [allOrders, activeOrgId]
  );

  // Allow opening order drawer directly from Dashboard link (?order=id)
  useEffect(() => {
    const paramId = searchParams.get('order');
    if (paramId && tenantOrders.some((o) => o.id === paramId)) {
      setSelectedId(paramId);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, tenantOrders, setSearchParams]);

  const selected = useMemo(
    () => tenantOrders.find((o) => o.id === selectedId) ?? null,
    [tenantOrders, selectedId]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('az');
    return tenantOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLocaleLowerCase('az').includes(q) ||
        o.items.some((i) => i.name.toLocaleLowerCase('az').includes(q))
      );
    });
  }, [tenantOrders, search, statusFilter]);

  const totalVolume = useMemo(
    () =>
      tenantOrders
        .filter((o) => o.status !== 'cancelled')
        .reduce((acc, o) => acc + o.totalAmount, 0),
    [tenantOrders]
  );

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<OrderFormValues>({
    resolver: zodResolver(orderSchema) as never,
    defaultValues: {
      customerName: '',
      customerPhone: '+994 ',
      itemName: '',
      quantity: 1,
      unitPrice: 250,
      channel: 'website',
      paymentMethod: 'Kart',
      notes: '',
    },
  });

  const onSubmit = (values: OrderFormValues) => {
    const totalAmount = values.quantity * values.unitPrice;
    const created = addOrder({
      organizationId: activeOrgId,
      customerName: values.customerName,
      customerPhone: values.customerPhone,
      channel: values.channel,
      status: 'pending',
      paymentMethod: values.paymentMethod,
      items: [
        {
          name: values.itemName,
          quantity: values.quantity,
          unitPrice: values.unitPrice,
        },
      ],
      totalAmount,
      notes: values.notes,
    });
    logAction({
      module: 'orders',
      action: 'create',
      target: `${created.orderNumber} (${created.customerName})`,
      details: `Yeni sifariş yaradıldı: ${formatCurrencyAZN(totalAmount)}`,
    });
    toast(`Sifariş ${created.orderNumber} yaradıldı`, 'success');
    reset();
    setModalOpen(false);
  };

  const handleStatusChange = (order: OrderRecord, nextStatus: OrderStatus) => {
    updateOrderStatus(order.id, nextStatus);
    logAction({
      module: 'orders',
      action: 'status_update',
      target: order.orderNumber,
      details: `Status "${STATUS_META[nextStatus].label}" olaraq yeniləndi.`,
    });
    toast(`Sifariş statusu "${STATUS_META[nextStatus].label}" oldu`, 'success');
  };

  const columns: TableColumn<OrderRecord>[] = [
    {
      key: 'orderNumber',
      header: 'Sifariş №',
      sortable: true,
      sortAccessor: (o) => o.orderNumber,
      render: (o) => (
        <div className="flex flex-col">
          <span className="font-bold text-[var(--wo-text-primary)] tabular-nums">
            {o.orderNumber}
          </span>
          <span className="text-[11px] text-[var(--wo-text-muted)]">
            {CHANNEL_LABEL[o.channel]}
          </span>
        </div>
      ),
    },
    {
      key: 'customerName',
      header: 'Sifarişçi',
      sortable: true,
      sortAccessor: (o) => o.customerName,
      render: (o) => (
        <div className="flex flex-col">
          <span className="font-semibold text-[var(--wo-text-primary)]">{o.customerName}</span>
          <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
            {o.customerPhone}
          </span>
        </div>
      ),
    },
    {
      key: 'items',
      header: 'Məhsul / Xidmət',
      render: (o) => (
        <span className="text-xs text-[var(--wo-text-secondary)]">
          {o.items[0]?.name}
          {o.items.length > 1 ? ` +${o.items.length - 1}` : ''}
        </span>
      ),
    },
    {
      key: 'totalAmount',
      header: 'Məbləğ',
      align: 'right',
      sortable: true,
      sortAccessor: (o) => o.totalAmount,
      render: (o) => (
        <span className="font-bold tabular-nums text-[var(--wo-text-primary)]">
          {formatCurrencyAZN(o.totalAmount)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortAccessor: (o) => o.status,
      render: (o) => (
        <Badge tone={STATUS_META[o.status].tone}>{STATUS_META[o.status].label}</Badge>
      ),
    },
    {
      key: 'createdAt',
      header: 'Tarix',
      sortable: true,
      sortAccessor: (o) => o.createdAt,
      render: (o) => (
        <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
          {formatDateAz(o.createdAt, 'dd MMM, HH:mm')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Əməliyyat',
      align: 'right',
      render: (o) => (
        <div
          className="inline-flex items-center justify-end gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${o.orderNumber} bax`}
            onClick={() => setSelectedId(o.id)}
          >
            <Eye className="w-4 h-4" />
          </Button>
          <Can permission="sales:delete">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${o.orderNumber} sil`}
              onClick={() => setDeleteTarget(o)}
            >
              <Trash2 className="w-4 h-4 text-red-500" />
            </Button>
          </Can>
        </div>
      ),
    },
  ];

  const currentStepIdx = selected
    ? selected.status === 'pending'
      ? 0
      : selected.status === 'processing'
      ? 1
      : selected.status === 'completed'
      ? 2
      : -1
    : -1;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Sifarişlər
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Veb sayt, WhatsApp, POS və korporativ sifarişlərin vahid idarəetməsi
          </p>
        </div>
        <Can permission="sales:create">
          <Button onClick={() => setModalOpen(true)} leftIcon={<Plus className="w-4 h-4" />}>
            Yeni sifariş
          </Button>
        </Can>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard padding="sm" className="flex flex-col gap-1">
          <span className="text-xs text-[var(--wo-text-muted)]">Cəmi sifariş</span>
          <span className="text-2xl font-bold tabular-nums">{tenantOrders.length}</span>
        </GlassCard>
        <GlassCard padding="sm" className="flex flex-col gap-1">
          <span className="text-xs text-[var(--wo-text-muted)]">İcrada / Gözləmədə</span>
          <span className="text-2xl font-bold tabular-nums text-amber-500">
            {tenantOrders.filter((o) => o.status === 'pending' || o.status === 'processing').length}
          </span>
        </GlassCard>
        <GlassCard padding="sm" className="flex flex-col gap-1">
          <span className="text-xs text-[var(--wo-text-muted)]">Aktiv sifariş dövriyyəsi</span>
          <span className="text-2xl font-bold tabular-nums text-[#FF4E00]">
            {formatCurrencyAZN(totalVolume)}
          </span>
        </GlassCard>
      </div>

      <GlassCard>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div className="w-full lg:max-w-sm">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Sifariş №, müştəri və ya məhsul axtar..."
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Sifariş axtar"
            />
          </div>
          <Tabs
            activeId={statusFilter}
            onChange={setStatusFilter}
            items={[
              { id: 'all', label: 'Hamısı', count: tenantOrders.length },
              {
                id: 'pending',
                label: 'Gözləmədə',
                count: tenantOrders.filter((o) => o.status === 'pending').length,
              },
              {
                id: 'processing',
                label: 'İcrada',
                count: tenantOrders.filter((o) => o.status === 'processing').length,
              },
              {
                id: 'completed',
                label: 'Tamamlandı',
                count: tenantOrders.filter((o) => o.status === 'completed').length,
              },
            ]}
          />
        </div>

        <Table
          data={filtered}
          columns={columns}
          rowKey={(o) => o.id}
          pageSize={6}
          onRowClick={(o) => setSelectedId(o.id)}
        />
      </GlassCard>

      {/* Create Order Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Yeni sifariş yarat"
        size="lg"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Sifarişçi adı"
              required
              placeholder="Məs. Fərid Əhmədov"
              error={errors.customerName?.message}
              {...register('customerName')}
            />
            <Input
              label="Telefon"
              required
              placeholder="+994 50 555 22 11"
              error={errors.customerPhone?.message}
              {...register('customerPhone')}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <Input
                label="Məhsul / Xidmət"
                required
                placeholder="Məs. Web Onlive Pro İllik Paket"
                error={errors.itemName?.message}
                {...register('itemName')}
              />
            </div>
            <Input
              label="Say"
              type="number"
              min={1}
              required
              error={errors.quantity?.message}
              {...register('quantity')}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label="Vahid qiyməti (₼)"
              type="number"
              min={1}
              required
              error={errors.unitPrice?.message}
              {...register('unitPrice')}
            />
            <Select
              label="Satış kanalı"
              options={[
                { value: 'website', label: 'Veb Sayt' },
                { value: 'whatsapp', label: 'WhatsApp' },
                { value: 'pos', label: 'Kassa (POS)' },
                { value: 'corporate', label: 'Korporativ' },
              ]}
              {...register('channel')}
            />
            <Select
              label="Ödəniş üsulu"
              options={[
                { value: 'Kart', label: 'Kart' },
                { value: 'Nağd', label: 'Nağd' },
                { value: 'Köçürmə', label: 'Köçürmə' },
              ]}
              {...register('paymentMethod')}
            />
          </div>
          <Textarea
            label="Sifariş qeydi"
            placeholder="Çatdırılma ünvanı və ya əlavə tələblər..."
            {...register('notes')}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Ləğv et
            </Button>
            <Button type="submit">Sifarişi yarat</Button>
          </div>
        </form>
      </Modal>

      {/* Order Detail Drawer with Status Stepper */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelectedId(null)}
        title={selected ? `Sifariş ${selected.orderNumber}` : ''}
        subtitle={selected?.customerName}
        size="lg"
      >
        {selected && (
          <div className="flex flex-col gap-6">
            <div className="flex items-center justify-between">
              <Badge tone={STATUS_META[selected.status].tone}>
                {STATUS_META[selected.status].label}
              </Badge>
              <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
                {formatDateAz(selected.createdAt)}
              </span>
            </div>

            {selected.status !== 'cancelled' && (
              <div className="glass-surface-subtle rounded-2xl p-4">
                <p className="text-xs font-bold text-[var(--wo-text-muted)] mb-3">
                  İcra mərhələsi (dəyişmək üçün klikləyin)
                </p>
                <Stepper
                  steps={STEPPER_STEPS}
                  currentStepIndex={currentStepIdx}
                  onStepClick={(idx) => {
                    const next = STEPPER_STEPS[idx]?.id as OrderStatus;
                    if (next) handleStatusChange(selected, next);
                  }}
                />
              </div>
            )}

            <div className="glass-surface-subtle rounded-2xl p-4 space-y-3">
              <p className="text-xs font-bold text-[var(--wo-text-muted)]">Sifariş tərkibi</p>
              {selected.items.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between text-sm py-1.5 border-b border-[var(--wo-glass-border)] last:border-0"
                >
                  <div>
                    <p className="font-semibold text-[var(--wo-text-primary)]">{item.name}</p>
                    <p className="text-xs text-[var(--wo-text-muted)] tabular-nums">
                      {item.quantity} × {formatCurrencyAZN(item.unitPrice)}
                    </p>
                  </div>
                  <span className="font-bold tabular-nums">
                    {formatCurrencyAZN(item.quantity * item.unitPrice)}
                  </span>
                </div>
              ))}
              <div className="flex items-center justify-between pt-2 text-base font-bold">
                <span>Yekun məbləğ</span>
                <span className="text-[#FF4E00] tabular-nums">
                  {formatCurrencyAZN(selected.totalAmount)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="glass-surface-subtle rounded-2xl p-3.5 flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-[#FF4E00]" />
                <span className="tabular-nums">{selected.customerPhone}</span>
              </div>
              <div className="glass-surface-subtle rounded-2xl p-3.5 flex items-center gap-2.5">
                <CreditCard className="w-4 h-4 text-[#FF4E00]" />
                <span>{selected.paymentMethod}</span>
              </div>
            </div>

            {selected.notes && (
              <div className="glass-surface-subtle rounded-2xl p-4 text-xs text-[var(--wo-text-secondary)]">
                <strong className="block text-[var(--wo-text-primary)] mb-1">Qeyd:</strong>
                {selected.notes}
              </div>
            )}

            <Can permission="sales:edit">
              <div className="flex flex-wrap gap-2">
                {selected.status !== 'completed' && (
                  <Button onClick={() => handleStatusChange(selected, 'completed')}>
                    Tamamlandı işarələ
                  </Button>
                )}
                {selected.status !== 'cancelled' && (
                  <Button
                    variant="danger"
                    onClick={() => handleStatusChange(selected, 'cancelled')}
                  >
                    Ləğv et
                  </Button>
                )}
              </div>
            </Can>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteOrder(deleteTarget.id);
          logAction({
            module: 'orders',
            action: 'delete',
            target: deleteTarget.orderNumber,
            severity: 'warning',
          });
          toast(`Sifariş ${deleteTarget.orderNumber} silindi`, 'info');
          if (selectedId === deleteTarget.id) setSelectedId(null);
          setDeleteTarget(null);
        }}
        title="Sifarişi silmək istəyirsiniz?"
        description={`${deleteTarget?.orderNumber ?? ''} nömrəli sifariş silinəcək.`}
        confirmLabel="Sil"
      />
    </div>
  );
}
