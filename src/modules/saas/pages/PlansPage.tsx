import { useCallback, useEffect, useState } from 'react';
import { Copy, Edit2, Plus, Power, ShieldAlert, SlidersHorizontal } from 'lucide-react';
import {
  Button,
  Checkbox,
  GlassCard,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
  toast,
} from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { PermissionMatrixTree } from '../components/PermissionMatrixTree';
import {
  clonePlanApi,
  createPlanApi,
  fetchPermissionCatalog,
  fetchPlans,
  togglePlanStatusApi,
  updatePlanApi,
} from '../services/saasApi';
import type { PermissionCatalogItem, PlanDto } from '../types';

const DURATION_LABELS: Record<string, string> = {
  DAY: 'Gün',
  MONTH: 'Ay',
  YEAR: 'İl',
  UNLIMITED: 'Limitsiz',
};

interface PlanFormState {
  code: string;
  name: string;
  description: string;
  price: number;
  currency: 'AZN' | 'USD' | 'EUR';
  durationUnit: 'DAY' | 'MONTH' | 'YEAR' | 'UNLIMITED';
  durationValue: number;
  trialDays: number;
  maxOrganizations: number;
  maxWebsites: number;
  maxUsers: number;
  maxStorageMb: number;
}

const EMPTY_FORM: PlanFormState = {
  code: '',
  name: '',
  description: '',
  price: 49,
  currency: 'AZN',
  durationUnit: 'MONTH',
  durationValue: 1,
  trialDays: 14,
  maxOrganizations: 1,
  maxWebsites: 3,
  maxUsers: 10,
  maxStorageMb: 1024,
};

function formatLimit(value: number, unit = '') {
  if (value < 0) return 'Limitsiz';
  if (value === 0) return `0${unit} (qadağan)`;
  return `${value}${unit}`;
}

export default function PlansPage() {
  const role = useAuthStore((s) => s.user.role);
  const isSuperAdmin = role === 'SuperAdmin';

  const [plans, setPlans] = useState<PlanDto[]>([]);
  const [catalog, setCatalog] = useState<PermissionCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanDto | null>(null);
  const [form, setForm] = useState<PlanFormState>(EMPTY_FORM);
  const [selectedPermIds, setSelectedPermIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  // Quick limits modal state
  const [limitsPlan, setLimitsPlan] = useState<PlanDto | null>(null);
  const [limitsForm, setLimitsForm] = useState({
    maxOrganizations: 1,
    maxWebsites: 1,
    maxUsers: 5,
    maxStorageMb: 500,
  });
  const [savingLimits, setSavingLimits] = useState(false);

  const loadData = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [planRes, catRes] = await Promise.all([
        fetchPlans(true),
        fetchPermissionCatalog(false),
      ]);
      setPlans(planRes.items);
      setCatalog(catRes.items);
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Planlar yüklənmədi.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditingPlan(null);
    setForm(EMPTY_FORM);
    setSelectedPermIds(new Set());
    setModalOpen(true);
  };

  const openEdit = (plan: PlanDto) => {
    setEditingPlan(plan);
    setForm({
      code: plan.code,
      name: plan.name,
      description: plan.description,
      price: plan.price,
      currency: (plan.currency as 'AZN' | 'USD' | 'EUR') || 'AZN',
      durationUnit: (plan.durationUnit as PlanFormState['durationUnit']) || 'MONTH',
      durationValue: Math.max(1, plan.durationValue || 1),
      trialDays: plan.trialDays,
      maxOrganizations: plan.maxOrganizations,
      maxWebsites: plan.maxWebsites,
      maxUsers: plan.maxUsers,
      maxStorageMb: plan.maxStorageMb,
    });
    setSelectedPermIds(new Set(plan.permissionIds));
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast('Validation', 'warning', 'Plan adı daxil edilməlidir.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        price: Number(form.price),
        durationValue: Number(form.durationValue),
        trialDays: Number(form.trialDays),
        maxOrganizations: Number(form.maxOrganizations),
        maxWebsites: Number(form.maxWebsites),
        maxUsers: Number(form.maxUsers),
        maxStorageMb: Number(form.maxStorageMb),
        permissionIds: Array.from(selectedPermIds),
      };
      if (editingPlan) {
        const { code: _omit, ...updatePayload } = payload;
        await updatePlanApi(editingPlan.id, updatePayload);
        toast('Plan yeniləndi', 'success', 'İcazə dəyişiklikləri dərhal qüvvəyə mindi.');
      } else {
        await createPlanApi(payload);
        toast('Yeni plan yaradıldı', 'success', form.name);
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      toast('Əməliyyat xətası', 'error', err instanceof Error ? err.message : 'Xəta baş verdi.');
    } finally {
      setSaving(false);
    }
  };

  const handleClone = async (plan: PlanDto) => {
    try {
      await clonePlanApi(plan.id);
      toast('Plan kopyalandı', 'success', `${plan.name} kopyası yaradıldı.`);
      await loadData();
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Kopyalama alınmadı.');
    }
  };

  const openLimitsModal = (plan: PlanDto) => {
    setLimitsPlan(plan);
    setLimitsForm({
      maxOrganizations: plan.maxOrganizations,
      maxWebsites: plan.maxWebsites,
      maxUsers: plan.maxUsers,
      maxStorageMb: plan.maxStorageMb,
    });
  };

  const handleSaveLimits = async () => {
    if (!limitsPlan) return;
    setSavingLimits(true);
    try {
      await updatePlanApi(limitsPlan.id, {
        maxOrganizations: Number(limitsForm.maxOrganizations),
        maxWebsites: Number(limitsForm.maxWebsites),
        maxUsers: Number(limitsForm.maxUsers),
        maxStorageMb: Number(limitsForm.maxStorageMb),
      });
      toast(
        'Limitlər yeniləndi',
        'success',
        `${limitsPlan.name}: Müəssisə (${formatLimit(limitsForm.maxOrganizations)}), Sayt (${formatLimit(limitsForm.maxWebsites)})`
      );
      setLimitsPlan(null);
      await loadData();
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Limitlər saxlanılmadı.');
    } finally {
      setSavingLimits(false);
    }
  };

  const handleToggle = async (plan: PlanDto) => {
    try {
      await togglePlanStatusApi(plan.id, !plan.isActive);
      toast(
        plan.isActive ? 'Plan deaktiv edildi' : 'Plan aktivləşdirildi',
        'info',
        plan.name
      );
      await loadData();
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Status dəyişmədi.');
    }
  };

  if (!isSuperAdmin) {
    return (
      <GlassCard className="max-w-xl mx-auto my-10 p-8 text-center flex flex-col items-center gap-3">
        <ShieldAlert className="w-8 h-8 text-red-500" aria-hidden="true" />
        <h1 className="text-lg font-bold">Giriş məhdudlaşdırılıb</h1>
        <p className="text-sm text-[var(--wo-text-muted)]">
          Bu bölməyə yalnız SuperAdmin daxil ola bilər.
        </p>
      </GlassCard>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
            Abunəlik Planları
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Plan limitlərini, qiymətlərini və daxil olan modul/ekran/funksiya icazələrini idarə edin.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="w-4 h-4" />
          Yeni Plan
        </Button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          <Skeleton className="h-64 rounded-3xl" />
          <Skeleton className="h-64 rounded-3xl" />
          <Skeleton className="h-64 rounded-3xl" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {plans.map((plan) => (
            <GlassCard key={plan.id} className="p-6 flex flex-col justify-between gap-5">
              <div className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-[var(--wo-text-primary)] truncate">
                      {plan.name}
                    </h2>
                    <p className="text-xs text-[var(--wo-text-muted)] mt-0.5 tabular-nums">
                      {plan.code} · {plan.isActive ? 'Aktiv' : 'Deaktiv'} ·{' '}
                      {plan.activeSubscriptions} Admin
                    </p>
                  </div>
                </div>

                <p className="text-xs text-[var(--wo-text-secondary)] leading-relaxed min-h-[2.5rem]">
                  {plan.description || 'Təsvir əlavə edilməyib.'}
                </p>

                <div className="flex items-baseline gap-1.5 py-2 border-y border-[var(--wo-glass-border)]">
                  <span className="text-2xl font-bold tabular-nums text-[var(--wo-text-primary)]">
                    {plan.price} {plan.currency}
                  </span>
                  <span className="text-xs text-[var(--wo-text-muted)]">
                    / {plan.durationUnit === 'UNLIMITED'
                      ? 'Limitsiz'
                      : `${plan.durationValue} ${DURATION_LABELS[plan.durationUnit] || plan.durationUnit}`}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--wo-text-muted)]">Müəssisə</span>
                    <span className="font-semibold tabular-nums">
                      {formatLimit(plan.maxOrganizations)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--wo-text-muted)]">Sayt</span>
                    <span className="font-semibold tabular-nums">
                      {formatLimit(plan.maxWebsites)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--wo-text-muted)]">İstifadəçi</span>
                    <span className="font-semibold tabular-nums">
                      {formatLimit(plan.maxUsers)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--wo-text-muted)]">Yaddaş</span>
                    <span className="font-semibold tabular-nums">
                      {formatLimit(plan.maxStorageMb, ' MB')}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-[var(--wo-text-muted)] tabular-nums">
                  Sınaq müddəti: {plan.trialDays} gün · Daxil olan icazə:{' '}
                  <strong className="text-[var(--wo-text-primary)]">
                    {plan.permissionIds.length}
                  </strong>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--wo-glass-border)]">
                <Button variant="secondary" size="sm" onClick={() => openLimitsModal(plan)}>
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Limitlər
                </Button>
                <Button variant="secondary" size="sm" onClick={() => openEdit(plan)}>
                  <Edit2 className="w-3.5 h-3.5" />
                  Redaktə et
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void handleClone(plan)}>
                  <Copy className="w-3.5 h-3.5" />
                  Kopyala
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleToggle(plan)}
                >
                  <Power className="w-3.5 h-3.5" />
                  {plan.isActive ? 'Deaktiv et' : 'Aktiv et'}
                </Button>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingPlan ? `Planı redaktə et: ${editingPlan.name}` : 'Yeni Abunəlik Planı'}
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Ləğv et
            </Button>
            <Button onClick={() => void handleSave()} loading={saving}>
              Yadda saxla
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5 max-h-[68vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Plan kodu"
              placeholder="məs. enterprise"
              value={form.code}
              disabled={Boolean(editingPlan)}
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
            />
            <Input
              label="Plan adı"
              placeholder="Məs. Korporativ"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>

          <Textarea
            label="Təsvir"
            rows={2}
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input
              label="Qiymət"
              type="number"
              min={0}
              value={form.price}
              onChange={(e) => setForm((f) => ({ ...f, price: Number(e.target.value) }))}
            />
            <Select
              label="Valyuta"
              value={form.currency}
              onChange={(e) =>
                setForm((f) => ({ ...f, currency: e.target.value as PlanFormState['currency'] }))
              }
              options={[
                { value: 'AZN', label: 'AZN' },
                { value: 'USD', label: 'USD' },
                { value: 'EUR', label: 'EUR' },
              ]}
            />
            <Select
              label="Müddət vahidi"
              value={form.durationUnit}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  durationUnit: e.target.value as PlanFormState['durationUnit'],
                }))
              }
              options={[
                { value: 'DAY', label: 'Gün' },
                { value: 'MONTH', label: 'Ay' },
                { value: 'YEAR', label: 'İl' },
                { value: 'UNLIMITED', label: 'Limitsiz' },
              ]}
            />
            <Input
              label="Sınaq (gün)"
              type="number"
              min={0}
              value={form.trialDays}
              onChange={(e) => setForm((f) => ({ ...f, trialDays: Number(e.target.value) }))}
            />
          </div>

          {form.durationUnit !== 'UNLIMITED' && (
            <div className="max-w-[200px]">
              <Input
                label="Müddət sayı"
                type="number"
                min={1}
                value={form.durationValue}
                onChange={(e) =>
                  setForm((f) => ({ ...f, durationValue: Number(e.target.value) }))
                }
              />
            </div>
          )}

          <div>
            <h3 className="text-sm font-bold text-[var(--wo-text-primary)] mb-1">Limitlər</h3>
            <p className="text-xs text-[var(--wo-text-muted)] mb-3">
              Bu paketi istifadə edən hər bir Adminin yarada biləcəyi maksimum sayı təyin edin. 0 = yaratmaq qadağandır.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="flex flex-col gap-1.5">
                <Input
                  label="Maks. müəssisə"
                  type="number"
                  min={0}
                  disabled={form.maxOrganizations < 0}
                  value={form.maxOrganizations < 0 ? '' : form.maxOrganizations}
                  placeholder={form.maxOrganizations < 0 ? 'Limitsiz' : '1'}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      maxOrganizations: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                />
                <Checkbox
                  label="Limitsiz"
                  checked={form.maxOrganizations < 0}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, maxOrganizations: e.target.checked ? -1 : 1 }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Input
                  label="Maks. sayt"
                  type="number"
                  min={0}
                  disabled={form.maxWebsites < 0}
                  value={form.maxWebsites < 0 ? '' : form.maxWebsites}
                  placeholder={form.maxWebsites < 0 ? 'Limitsiz' : '1'}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      maxWebsites: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                />
                <Checkbox
                  label="Limitsiz"
                  checked={form.maxWebsites < 0}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, maxWebsites: e.target.checked ? -1 : 1 }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Input
                  label="Maks. istifadəçi"
                  type="number"
                  min={0}
                  disabled={form.maxUsers < 0}
                  value={form.maxUsers < 0 ? '' : form.maxUsers}
                  placeholder={form.maxUsers < 0 ? 'Limitsiz' : '5'}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      maxUsers: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                />
                <Checkbox
                  label="Limitsiz"
                  checked={form.maxUsers < 0}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, maxUsers: e.target.checked ? -1 : 5 }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Input
                  label="Maks. yaddaş (MB)"
                  type="number"
                  min={0}
                  disabled={form.maxStorageMb < 0}
                  value={form.maxStorageMb < 0 ? '' : form.maxStorageMb}
                  placeholder={form.maxStorageMb < 0 ? 'Limitsiz' : '500'}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      maxStorageMb: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                />
                <Checkbox
                  label="Limitsiz"
                  checked={form.maxStorageMb < 0}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, maxStorageMb: e.target.checked ? -1 : 500 }))
                  }
                />
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-[var(--wo-text-primary)] mb-2">
              Plana daxil olan modul, ekran və funksiyalar
            </h3>
            <PermissionMatrixTree
              items={catalog}
              selectedIds={selectedPermIds}
              onToggleId={(id) =>
                setSelectedPermIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })
              }
              onToggleMany={(ids, checked) =>
                setSelectedPermIds((prev) => {
                  const next = new Set(prev);
                  for (const id of ids) {
                    if (checked) next.add(id);
                    else next.delete(id);
                  }
                  return next;
                })
              }
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(limitsPlan)}
        onClose={() => setLimitsPlan(null)}
        title={limitsPlan ? `Paket limitləri: ${limitsPlan.name}` : 'Paket limitləri'}
        description="Dəyişikliklər bu paketdə olan bütün istifadəçilərə dərhal tətbiq edilir. Mövcud artıq qeydlər silinmir."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setLimitsPlan(null)}>
              Ləğv et
            </Button>
            <Button onClick={() => void handleSaveLimits()} loading={savingLimits}>
              Limitləri saxla
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <Input
              label="Maks. müəssisə sayı"
              type="number"
              min={0}
              disabled={limitsForm.maxOrganizations < 0}
              value={limitsForm.maxOrganizations < 0 ? '' : limitsForm.maxOrganizations}
              placeholder={limitsForm.maxOrganizations < 0 ? 'Limitsiz' : '1'}
              onChange={(e) =>
                setLimitsForm((f) => ({
                  ...f,
                  maxOrganizations: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
            <Checkbox
              label="Limitsiz müəssisə"
              checked={limitsForm.maxOrganizations < 0}
              onChange={(e) =>
                setLimitsForm((f) => ({ ...f, maxOrganizations: e.target.checked ? -1 : 1 }))
              }
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Input
              label="Maks. sayt sayı"
              type="number"
              min={0}
              disabled={limitsForm.maxWebsites < 0}
              value={limitsForm.maxWebsites < 0 ? '' : limitsForm.maxWebsites}
              placeholder={limitsForm.maxWebsites < 0 ? 'Limitsiz' : '1'}
              onChange={(e) =>
                setLimitsForm((f) => ({
                  ...f,
                  maxWebsites: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
            <Checkbox
              label="Limitsiz sayt"
              checked={limitsForm.maxWebsites < 0}
              onChange={(e) =>
                setLimitsForm((f) => ({ ...f, maxWebsites: e.target.checked ? -1 : 1 }))
              }
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Input
              label="Maks. istifadəçi sayı"
              type="number"
              min={0}
              disabled={limitsForm.maxUsers < 0}
              value={limitsForm.maxUsers < 0 ? '' : limitsForm.maxUsers}
              placeholder={limitsForm.maxUsers < 0 ? 'Limitsiz' : '5'}
              onChange={(e) =>
                setLimitsForm((f) => ({
                  ...f,
                  maxUsers: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
            <Checkbox
              label="Limitsiz istifadəçi"
              checked={limitsForm.maxUsers < 0}
              onChange={(e) =>
                setLimitsForm((f) => ({ ...f, maxUsers: e.target.checked ? -1 : 5 }))
              }
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Input
              label="Maks. yaddaş (MB)"
              type="number"
              min={0}
              disabled={limitsForm.maxStorageMb < 0}
              value={limitsForm.maxStorageMb < 0 ? '' : limitsForm.maxStorageMb}
              placeholder={limitsForm.maxStorageMb < 0 ? 'Limitsiz' : '500'}
              onChange={(e) =>
                setLimitsForm((f) => ({
                  ...f,
                  maxStorageMb: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
            <Checkbox
              label="Limitsiz yaddaş"
              checked={limitsForm.maxStorageMb < 0}
              onChange={(e) =>
                setLimitsForm((f) => ({ ...f, maxStorageMb: e.target.checked ? -1 : 500 }))
              }
            />
          </div>
        </div>
        {limitsPlan && (
          <p className="text-xs text-[var(--wo-text-muted)] mt-4 pt-3 border-t border-[var(--wo-glass-border)] tabular-nums">
            Bu paketdə aktiv Admin sayı: <strong>{limitsPlan.activeSubscriptions}</strong> · 0 dəyəri yeni qeyd yaratmağı bloklayır.
          </p>
        )}
      </Modal>
    </div>
  );
}
