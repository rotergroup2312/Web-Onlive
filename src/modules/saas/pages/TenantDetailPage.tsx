import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, PauseCircle, PlayCircle, Save, ShieldAlert } from 'lucide-react';
import {
  Button,
  GlassCard,
  Input,
  Select,
  Skeleton,
  Tabs,
  toast,
} from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { PermissionMatrixTree } from '../components/PermissionMatrixTree';
import {
  assignTenantPlanApi,
  extendTenantSubscriptionApi,
  fetchPermissionCatalog,
  fetchPlans,
  fetchTenantDetail,
  resumeTenantSubscriptionApi,
  saveTenantOverridesApi,
  suspendTenantSubscriptionApi,
} from '../services/saasApi';
import type { PermissionCatalogItem, PlanDto, TenantDetailDto } from '../types';

function UsageRow({ label, current, max }: { label: string; current: number; max: number }) {
  const unlimited = max < 0;
  const pct = unlimited ? 0 : max === 0 ? 100 : Math.min(100, Math.round((current / max) * 100));
  const over = !unlimited && current >= max;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--wo-text-secondary)]">{label}</span>
        <span className={`tabular-nums font-semibold ${over ? 'text-red-500' : 'text-[var(--wo-text-primary)]'}`}>
          {current} / {unlimited ? 'Limitsiz' : max}
        </span>
      </div>
      {!unlimited && (
        <div className="h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${over ? 'bg-red-500' : 'bg-[#FF4E00]'}`}
            style={{ width: `${Math.max(2, pct)}%` }}
          />
        </div>
      )}
    </div>
  );
}

export default function TenantDetailPage() {
  const { tenantId = '' } = useParams();
  const role = useAuthStore((s) => s.user.role);
  const isSuperAdmin = role === 'SuperAdmin';

  const [tab, setTab] = useState<'subscription' | 'overrides' | 'data'>('subscription');
  const [tenant, setTenant] = useState<TenantDetailDto | null>(null);
  const [plans, setPlans] = useState<PlanDto[]>([]);
  const [catalog, setCatalog] = useState<PermissionCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [extendUnit, setExtendUnit] = useState<'DAY' | 'MONTH' | 'YEAR'>('MONTH');
  const [extendValue, setExtendValue] = useState(1);
  const [suspendReason, setSuspendReason] = useState('Ödəniş gecikməsi');
  const [busy, setBusy] = useState(false);

  const [deniedIds, setDeniedIds] = useState<Set<string>>(new Set());
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const loadDetail = useCallback(async () => {
    if (!isSuperAdmin || !tenantId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [tRes, pRes, cRes] = await Promise.all([
        fetchTenantDetail(tenantId),
        fetchPlans(false),
        fetchPermissionCatalog(false),
      ]);
      setTenant(tRes.tenant);
      setPlans(pRes.items);
      setCatalog(cRes.items);
      setSelectedPlanId(tRes.tenant.currentSubscription?.planId || pRes.items[0]?.id || '');

      const nextDenied = new Set<string>();
      const nextReasons: Record<string, string> = {};
      for (const o of tRes.tenant.overrides) {
        nextDenied.add(o.permissionId);
        nextReasons[o.permissionId] = o.reason;
      }
      setDeniedIds(nextDenied);
      setReasons(nextReasons);
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Detallar yüklənmədi.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, tenantId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const planCatalogItems = useMemo(() => {
    if (!tenant?.currentSubscription) return [];
    const allowed = new Set(tenant.currentSubscription.planPermissionIds);
    return catalog.filter((c) => allowed.has(c.id));
  }, [tenant, catalog]);

  const handleAssignPlan = async () => {
    if (!selectedPlanId) return;
    setBusy(true);
    try {
      const res = await assignTenantPlanApi(tenantId, { planId: selectedPlanId });
      setTenant(res.tenant);
      toast('Plan yeniləndi', 'success', 'Yeni icazə və limitlər dərhal qüvvəyə mindi.');
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Plan dəyişmədi.');
    } finally {
      setBusy(false);
    }
  };

  const handleExtend = async () => {
    setBusy(true);
    try {
      const res = await extendTenantSubscriptionApi(tenantId, {
        unit: extendUnit,
        value: Math.max(1, Number(extendValue)),
      });
      setTenant(res.tenant);
      toast('Müddət uzadıldı', 'success', 'Abunəlik aktiv vəziyyətə gətirildi.');
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Uzatma alınmadı.');
    } finally {
      setBusy(false);
    }
  };

  const handleSuspend = async () => {
    setBusy(true);
    try {
      const res = await suspendTenantSubscriptionApi(tenantId, suspendReason);
      setTenant(res.tenant);
      toast('Abunəlik dayandırıldı', 'warning', suspendReason);
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Dayandırma alınmadı.');
    } finally {
      setBusy(false);
    }
  };

  const handleResume = async () => {
    setBusy(true);
    try {
      const res = await resumeTenantSubscriptionApi(tenantId);
      setTenant(res.tenant);
      toast('Abunəlik bərpa edildi', 'success');
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Bərpa alınmadı.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOverrides = async () => {
    setBusy(true);
    try {
      const overrides = Array.from(deniedIds).map((permissionId) => ({
        permissionId,
        reason: reasons[permissionId]?.trim() || 'SuperAdmin fərdi məhdudiyyəti',
      }));
      const res = await saveTenantOverridesApi(tenantId, overrides);
      setTenant(res.tenant);
      toast(
        'Məhdudiyyətlər saxlanıldı',
        'success',
        'Dəyişiklik bu Admin və onun bütün istifadəçilərinə dərhal tətbiq edildi.'
      );
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Saxlanılmadı.');
    } finally {
      setBusy(false);
    }
  };

  if (!isSuperAdmin) {
    return (
      <GlassCard className="max-w-xl mx-auto my-10 p-8 text-center flex flex-col items-center gap-3">
        <ShieldAlert className="w-8 h-8 text-red-500" aria-hidden="true" />
        <h1 className="text-lg font-bold">Giriş məhdudlaşdırılıb</h1>
      </GlassCard>
    );
  }

  if (loading || !tenant) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full rounded-3xl" />
      </div>
    );
  }

  const sub = tenant.currentSubscription;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            to="/superadmin/tenants"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--wo-text-muted)] hover:text-[#FF4E00] mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Adminlər siyahısına qayıt
          </Link>
          <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">{tenant.name}</h1>
          <p className="text-xs text-[var(--wo-text-muted)] mt-1 tabular-nums">
            {tenant.slug} · Status: {sub?.status || tenant.status} · İcazə versiyası: v{tenant.permissionsVersion}
          </p>
        </div>
      </div>

      <Tabs
        activeId={tab}
        onChange={(id) => setTab(id as typeof tab)}
        items={[
          { id: 'subscription', label: 'Abunəlik və Limitlər' },
          { id: 'overrides', label: `Fərdi Məhdudiyyətlər (${deniedIds.size})` },
          { id: 'data', label: `Məlumat və İstifadəçilər (${tenant.users.length})` },
        ]}
      />

      {tab === 'subscription' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GlassCard className="p-6 flex flex-col gap-4">
            <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
              Cari Plan və Limit İstifadəsi
            </h2>
            {sub ? (
              <>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-[var(--wo-text-muted)] tabular-nums">
                  <span>Plan: <strong className="text-[var(--wo-text-primary)]">{sub.planName}</strong></span>
                  <span>Status: <strong className="text-[var(--wo-text-primary)]">{sub.status}</strong></span>
                  <span>Bitmə: <strong className="text-[var(--wo-text-primary)]">{sub.endsAt ? new Date(sub.endsAt).toLocaleDateString('az-AZ') : 'Limitsiz'}</strong></span>
                </div>
                <div className="flex flex-col gap-3.5 pt-2">
                  <UsageRow label="Müəssisələr" current={tenant.usage.organizations} max={sub.limits.maxOrganizations} />
                  <UsageRow label="Saytlar" current={tenant.usage.websites} max={sub.limits.maxWebsites} />
                  <UsageRow label="İstifadəçilər" current={tenant.usage.users} max={sub.limits.maxUsers} />
                  <UsageRow label="Yaddaş (MB)" current={tenant.usage.storageMb} max={sub.limits.maxStorageMb} />
                </div>
              </>
            ) : (
              <p className="text-sm text-[var(--wo-text-muted)]">Aktiv abunəlik yoxdur.</p>
            )}
          </GlassCard>

          <GlassCard className="p-6 flex flex-col gap-5">
            <div className="flex flex-col gap-3">
              <h2 className="text-base font-bold text-[var(--wo-text-primary)]">Planı dəyiş</h2>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Select
                    label="Yeni plan"
                    value={selectedPlanId}
                    onChange={(e) => setSelectedPlanId(e.target.value)}
                    options={plans.map((p) => ({ value: p.id, label: `${p.name} (${p.price} ${p.currency})` }))}
                  />
                </div>
                <Button onClick={() => void handleAssignPlan()} loading={busy}>
                  Təyin et
                </Button>
              </div>
              <p className="text-xs text-[var(--wo-text-muted)]">
                Plan kiçildildikdə mövcud artıq məlumatlar saxlanılır, yalnız yeni qeydlər bloklanır.
              </p>
            </div>

            <div className="border-t border-[var(--wo-glass-border)] pt-4 flex flex-col gap-3">
              <h3 className="text-sm font-bold text-[var(--wo-text-primary)]">Müddəti uzat</h3>
              <div className="flex items-end gap-2">
                <div className="w-28">
                  <Input
                    label="Miqdar"
                    type="number"
                    min={1}
                    value={extendValue}
                    onChange={(e) => setExtendValue(Number(e.target.value))}
                  />
                </div>
                <div className="flex-1">
                  <Select
                    label="Vahid"
                    value={extendUnit}
                    onChange={(e) => setExtendUnit(e.target.value as 'DAY' | 'MONTH' | 'YEAR')}
                    options={[
                      { value: 'DAY', label: 'Gün' },
                      { value: 'MONTH', label: 'Ay' },
                      { value: 'YEAR', label: 'İl' },
                    ]}
                  />
                </div>
                <Button variant="secondary" onClick={() => void handleExtend()} loading={busy}>
                  Uzat
                </Button>
              </div>
            </div>

            <div className="border-t border-[var(--wo-glass-border)] pt-4 flex flex-col gap-3">
              <h3 className="text-sm font-bold text-[var(--wo-text-primary)]">Dayandırma / Bərpa</h3>
              {sub?.status === 'SUSPENDED' ? (
                <Button onClick={() => void handleResume()} loading={busy}>
                  <PlayCircle className="w-4 h-4" />
                  Abunəliyi bərpa et
                </Button>
              ) : (
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Input
                      label="Dayandırma səbəbi"
                      value={suspendReason}
                      onChange={(e) => setSuspendReason(e.target.value)}
                    />
                  </div>
                  <Button variant="danger" onClick={() => void handleSuspend()} loading={busy}>
                    <PauseCircle className="w-4 h-4" />
                    Dayandır
                  </Button>
                </div>
              )}
            </div>
          </GlassCard>
        </div>
      )}

      {tab === 'overrides' && (
        <GlassCard className="p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
                Fərdi İcazə Məhdudiyyətləri (DENY)
              </h2>
              <p className="text-xs text-[var(--wo-text-muted)] mt-1">
                İşarələnmiş icazələr bu Admin və onun yaratdığı bütün istifadəçilər üçün planda olsa belə dərhal bağlanır.
              </p>
            </div>
            <Button onClick={() => void handleSaveOverrides()} loading={busy}>
              <Save className="w-4 h-4" />
              Məhdudiyyətləri saxla
            </Button>
          </div>
          <PermissionMatrixTree
            items={planCatalogItems}
            selectedIds={deniedIds}
            mode="deny"
            reasons={reasons}
            onReasonChange={(id, val) => setReasons((prev) => ({ ...prev, [id]: val }))}
            onToggleId={(id) =>
              setDeniedIds((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            onToggleMany={(ids, checked) =>
              setDeniedIds((prev) => {
                const next = new Set(prev);
                for (const id of ids) {
                  if (checked) next.add(id);
                  else next.delete(id);
                }
                return next;
              })
            }
            emptyText="Bu təşkilatın aktiv planında icazə tapılmadı."
          />
        </GlassCard>
      )}

      {tab === 'data' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GlassCard className="p-5 flex flex-col gap-3">
            <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
              İstifadəçilər ({tenant.users.length})
            </h2>
            <div className="divide-y divide-[var(--wo-glass-border)]">
              {tenant.users.map((u) => (
                <div key={u.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold text-[var(--wo-text-primary)]">{u.fullName}</p>
                    <p className="text-[var(--wo-text-muted)]">
                      {u.email} · {u.role === 'Admin' ? 'Admin' : u.tenantRole?.name || 'İstifadəçi'}
                    </p>
                  </div>
                  <span className={u.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}>
                    {u.isActive ? 'Aktiv' : 'Deaktiv'}
                  </span>
                </div>
              ))}
            </div>
          </GlassCard>

          <GlassCard className="p-5 flex flex-col gap-3">
            <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
              Müəssisələr ({tenant.organizations.length}) və Vəzifələr ({tenant.roles.length})
            </h2>
            <div className="divide-y divide-[var(--wo-glass-border)]">
              {tenant.organizations.map((o) => (
                <div key={o.id} className="py-2.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--wo-text-primary)]">{o.name}</span>
                  <span className="text-[var(--wo-text-muted)] tabular-nums">
                    {o.city} · {o.websiteCount} sayt
                  </span>
                </div>
              ))}
              {tenant.roles.map((r) => (
                <div key={r.id} className="py-2.5 flex items-center justify-between text-xs">
                  <span className="text-[var(--wo-text-secondary)]">Vəzifə: {r.name}</span>
                  <span className="text-[var(--wo-text-muted)] tabular-nums">
                    {r.userCount} ist. · {r.permissionCount} icazə
                  </span>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      )}
    </div>
  );
}
