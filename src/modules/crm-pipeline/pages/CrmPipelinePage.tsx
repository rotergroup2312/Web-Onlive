import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Search, Building2, Calendar, GripVertical, Trash2 } from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { useAudit } from '../../../lib/audit/useAudit';
import { Can } from '../../../lib/rbac/usePermission';
import { formatCurrencyAZN } from '../../../lib/utils/format';
import { usePipelineStore } from '../services/pipelineStore';
import type { DealCard, PipelineStageId } from '../types';
import {
  Badge,
  Button,
  Drawer,
  GlassCard,
  Input,
  KanbanBoard,
  Modal,
  Select,
  Textarea,
  toast,
  type KanbanColumnDef,
} from '../../../components/ui';

const STAGES: { id: PipelineStageId; title: string; color: string }[] = [
  { id: 'new', title: 'Yeni Lid', color: '#ac897e' },
  { id: 'contacted', title: 'Əlaqə Quruldu', color: '#38bdf8' },
  { id: 'proposal', title: 'Təklif Göndərildi', color: '#ffb68d' },
  { id: 'negotiation', title: 'Danışıqlar', color: '#FF4E00' },
  { id: 'won', title: 'Qazanıldı', color: '#2ED573' },
];

const dealSchema = z.object({
  title: z.string().min(3, 'Sövdələşmə adı ən azı 3 simvol olmalıdır'),
  company: z.string().min(2, 'Şirkət adı daxil edilməlidir'),
  contactName: z.string().min(2, 'Əlaqə şəxsi daxil edilməlidir'),
  value: z.coerce.number().min(50, 'Məbləğ ən azı 50 ₼ olmalıdır'),
  probability: z.coerce.number().min(5).max(100),
  columnId: z.enum(['new', 'contacted', 'proposal', 'negotiation', 'won']),
  expectedCloseDate: z.string().min(4, 'Tarix seçilməlidir'),
  notes: z.string().optional(),
});

type DealFormValues = z.infer<typeof dealSchema>;

export default function CrmPipelinePage() {
  const activeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const currentUser = useAuthStore((s) => s.user);
  const allDeals = usePipelineStore((s) => s.deals);
  const addDeal = usePipelineStore((s) => s.addDeal);
  const moveDeal = usePipelineStore((s) => s.moveDeal);
  const deleteDeal = usePipelineStore((s) => s.deleteDeal);
  const { logAction } = useAudit();

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const tenantDeals = useMemo(
    () => allDeals.filter((d) => d.organizationId === activeOrgId),
    [allDeals, activeOrgId]
  );

  const filteredDeals = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('az');
    if (!q) return tenantDeals;
    return tenantDeals.filter(
      (d) =>
        d.title.toLocaleLowerCase('az').includes(q) ||
        d.company.toLocaleLowerCase('az').includes(q) ||
        d.contactName.toLocaleLowerCase('az').includes(q)
    );
  }, [tenantDeals, search]);

  const selectedDeal = useMemo(
    () => tenantDeals.find((d) => d.id === selectedId) ?? null,
    [tenantDeals, selectedId]
  );

  const columns: KanbanColumnDef[] = useMemo(
    () =>
      STAGES.map((stage) => {
        const stageDeals = filteredDeals.filter((d) => d.columnId === stage.id);
        const total = stageDeals.reduce((sum, d) => sum + d.value, 0);
        return {
          id: stage.id,
          title: stage.title,
          accentColor: stage.color,
          subtitle: formatCurrencyAZN(total),
        };
      }),
    [filteredDeals]
  );

  const totalPipelineValue = useMemo(
    () => tenantDeals.reduce((sum, d) => sum + d.value, 0),
    [tenantDeals]
  );

  const wonValue = useMemo(
    () => tenantDeals.filter((d) => d.columnId === 'won').reduce((sum, d) => sum + d.value, 0),
    [tenantDeals]
  );

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<DealFormValues>({
    resolver: zodResolver(dealSchema) as never,
    defaultValues: {
      title: '',
      company: '',
      contactName: '',
      value: 2500,
      probability: 40,
      columnId: 'new',
      expectedCloseDate: '2025-06-30',
      notes: '',
    },
  });

  const handleMove = (dealId: string, toColumnId: string) => {
    const targetStage = STAGES.find((s) => s.id === toColumnId);
    const deal = tenantDeals.find((d) => d.id === dealId);
    moveDeal(dealId, toColumnId as PipelineStageId);
    if (deal && targetStage) {
      logAction({
        module: 'crm-pipeline',
        action: 'stage_move',
        target: deal.title,
        details: `Mərhələ "${targetStage.title}" olaraq dəyişdirildi.`,
      });
      toast(`"${deal.title}" → ${targetStage.title}`, 'success');
    }
  };

  const onSubmit = (values: DealFormValues) => {
    addDeal({
      ...values,
      organizationId: activeOrgId,
      owner: currentUser.fullName,
    });
    logAction({
      module: 'crm-pipeline',
      action: 'create',
      target: values.title,
      details: `Yeni sövdələşmə: ${formatCurrencyAZN(values.value)}`,
    });
    toast(`"${values.title}" boru xəttinə əlavə edildi`, 'success');
    reset();
    setModalOpen(false);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            CRM Boru Xətti
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Sövdələşmələri mərhələlər arasında sürükləyib buraxaraq idarə edin
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:w-64">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Sövdələşmə və ya şirkət axtar..."
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Sövdələşmə axtar"
            />
          </div>
          <Can permission="crm:create">
            <Button onClick={() => setModalOpen(true)} leftIcon={<Plus className="w-4 h-4" />}>
              Yeni sövdələşmə
            </Button>
          </Can>
        </div>
      </div>

      {/* Pipeline Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard padding="sm" className="flex flex-col gap-1">
          <span className="text-xs text-[var(--wo-text-muted)]">Ümumi boru xətti dəyəri</span>
          <span className="text-2xl font-bold tabular-nums text-[var(--wo-text-primary)]">
            {formatCurrencyAZN(totalPipelineValue)}
          </span>
        </GlassCard>
        <GlassCard padding="sm" className="flex flex-col gap-1">
          <span className="text-xs text-[var(--wo-text-muted)]">Qazanılmış sövdələşmələr</span>
          <span className="text-2xl font-bold tabular-nums text-emerald-500">
            {formatCurrencyAZN(wonValue)}
          </span>
        </GlassCard>
        <GlassCard padding="sm" className="flex flex-col gap-1">
          <span className="text-xs text-[var(--wo-text-muted)]">Aktiv sövdələşmə sayı</span>
          <span className="text-2xl font-bold tabular-nums text-[#FF4E00]">
            {tenantDeals.length} ədəd
          </span>
        </GlassCard>
      </div>

      {/* Drag & Drop Kanban Board */}
      <KanbanBoard
        columns={columns}
        items={filteredDeals}
        onMoveItem={handleMove}
        renderCard={(deal) => (
          <div
            onClick={() => setSelectedId(deal.id)}
            className="glass-surface-subtle rounded-2xl p-3.5 flex flex-col gap-2.5 hover:border-[var(--wo-glass-border-strong)] transition-colors"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-bold text-[var(--wo-text-primary)] leading-snug">
                {deal.title}
              </p>
              <GripVertical className="w-4 h-4 text-[var(--wo-text-muted)] shrink-0 mt-0.5" />
            </div>

            <div className="flex items-center gap-1.5 text-xs text-[var(--wo-text-muted)]">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{deal.company}</span>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[var(--wo-glass-border)]">
              <span className="text-sm font-bold text-[#FF4E00] tabular-nums">
                {formatCurrencyAZN(deal.value)}
              </span>
              <Badge tone={deal.columnId === 'won' ? 'success' : 'neutral'}>
                {deal.probability}%
              </Badge>
            </div>
          </div>
        )}
      />

      {/* Create Deal Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Yeni sövdələşmə yarat"
        size="lg"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <Input
            label="Sövdələşmə adı"
            required
            placeholder="Məs. Korporativ Veb Platforma"
            error={errors.title?.message}
            {...register('title')}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Şirkət"
              required
              placeholder="Məs. Abşeron Holdinq"
              error={errors.company?.message}
              {...register('company')}
            />
            <Input
              label="Əlaqə şəxsi"
              required
              placeholder="Məs. Vüsal Məmmədov"
              error={errors.contactName?.message}
              {...register('contactName')}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label="Dəyər (₼)"
              type="number"
              required
              error={errors.value?.message}
              {...register('value')}
            />
            <Input
              label="Ehtimal (%)"
              type="number"
              min={5}
              max={100}
              error={errors.probability?.message}
              {...register('probability')}
            />
            <Select
              label="Mərhələ"
              options={STAGES.map((s) => ({ value: s.id, label: s.title }))}
              {...register('columnId')}
            />
          </div>
          <Input
            label="Gözlənilən bağlanma tarixi"
            type="date"
            error={errors.expectedCloseDate?.message}
            {...register('expectedCloseDate')}
          />
          <Textarea
            label="Qeydlər"
            placeholder="Müştərinin əsas tələbləri..."
            {...register('notes')}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Ləğv et
            </Button>
            <Button type="submit">Yarat</Button>
          </div>
        </form>
      </Modal>

      {/* Deal Detail & Stage Move Drawer */}
      <Drawer
        open={Boolean(selectedDeal)}
        onClose={() => setSelectedId(null)}
        title={selectedDeal?.title}
        subtitle={selectedDeal?.company}
      >
        {selectedDeal && (
          <div className="flex flex-col gap-5">
            <div className="glass-surface-subtle rounded-2xl p-4 flex items-center justify-between">
              <div>
                <span className="text-xs text-[var(--wo-text-muted)] block">Sövdələşmə dəyəri</span>
                <span className="text-2xl font-bold text-[#FF4E00] tabular-nums">
                  {formatCurrencyAZN(selectedDeal.value)}
                </span>
              </div>
              <Badge tone={selectedDeal.columnId === 'won' ? 'success' : 'brand'}>
                {selectedDeal.probability}% ehtimal
              </Badge>
            </div>

            <Can permission="crm:edit">
              <Select
                label="Mərhələni dəyişdir"
                value={selectedDeal.columnId}
                onChange={(e) => handleMove(selectedDeal.id, e.target.value)}
                options={STAGES.map((s) => ({ value: s.id, label: s.title }))}
              />
            </Can>

            <div className="glass-surface-subtle rounded-2xl p-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--wo-text-muted)]">Əlaqə şəxsi</span>
                <span className="font-semibold">{selectedDeal.contactName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--wo-text-muted)]">Məsul menecer</span>
                <span className="font-semibold">{selectedDeal.owner}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--wo-text-muted)] flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" /> Hədəf tarix
                </span>
                <span className="font-semibold tabular-nums">{selectedDeal.expectedCloseDate}</span>
              </div>
            </div>

            {selectedDeal.notes && (
              <div className="glass-surface-subtle rounded-2xl p-4 text-sm text-[var(--wo-text-secondary)]">
                {selectedDeal.notes}
              </div>
            )}

            <Can permission="crm:delete">
              <Button
                variant="danger"
                onClick={() => {
                  const target = selectedDeal;
                  deleteDeal(target.id);
                  logAction({
                    module: 'crm-pipeline',
                    action: 'delete',
                    target: target.title,
                    severity: 'warning',
                  });
                  toast(`"${target.title}" silindi`, 'info');
                  setSelectedId(null);
                }}
                leftIcon={<Trash2 className="w-4 h-4" />}
              >
                Sövdələşməni sil
              </Button>
            </Can>
          </div>
        )}
      </Drawer>
    </div>
  );
}
