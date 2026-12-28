import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus, ShieldAlert } from 'lucide-react';
import {
  Button,
  Checkbox,
  GlassCard,
  Input,
  Modal,
  Select,
  Skeleton,
  toast,
} from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import {
  createTenantAdminApi,
  fetchPlans,
  fetchTenants,
} from '../services/saasApi';
import type { PlanDto, TenantOverviewItem } from '../types';

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  TRIAL: { label: 'Sınaq', color: 'text-sky-600 dark:text-sky-400' },
  ACTIVE: { label: 'Aktiv', color: 'text-emerald-600 dark:text-emerald-400' },
  GRACE: { label: 'Güzəşt', color: 'text-orange-600 dark:text-orange-400' },
  READ_ONLY: { label: 'Yalnız oxuma', color: 'text-red-600 dark:text-red-400' },
  SUSPENDED: { label: 'Dayandırılıb', color: 'text-red-600 dark:text-red-400' },
};

export default function TenantsPage() {
  const role = useAuthStore((s) => s.user.role);
  const isSuperAdmin = role === 'SuperAdmin';

  const [tenants, setTenants] = useState<TenantOverviewItem[]>([]);
  const [plans, setPlans] = useState<PlanDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [tenantName, setTenantName] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [planId, setPlanId] = useState('');
  const [useTrial, setUseTrial] = useState(true);

  const loadData = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [tRes, pRes] = await Promise.all([fetchTenants(), fetchPlans(false)]);
      setTenants(tRes.items);
      setPlans(pRes.items);
      if (!planId && pRes.items[0]) {
        setPlanId(pRes.items[0].id);
      }
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Məlumatlar yüklənmədi.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, planId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async () => {
    if (!tenantName.trim() || !adminFullName.trim() || !adminEmail.trim() || adminPassword.length < 8) {
      toast('Yoxlama', 'warning', 'Bütün sahələri doldurun (şifrə ən azı 8 simvol).');
      return;
    }
    setSaving(true);
    try {
      await createTenantAdminApi({
        tenantName: tenantName.trim(),
        adminFullName: adminFullName.trim(),
        adminEmail: adminEmail.trim(),
        adminPassword,
        planId,
        useTrial,
      });
      toast('Admin və təşkilat yaradıldı', 'success', tenantName);
      setModalOpen(false);
      setTenantName('');
      setAdminFullName('');
      setAdminEmail('');
      setAdminPassword('');
      await loadData();
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Yaratma alınmadı.');
    } finally {
      setSaving(false);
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
            Adminlər və Abunəliklər
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Hər Adminə təyin olunmuş plan, limit istifadəsi və fərdi icazə məhdudiyyətləri.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="w-4 h-4" />
          Yeni Admin
        </Button>
      </div>

      <GlassCard className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-5 flex flex-col gap-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : tenants.length === 0 ? (
          <div className="p-10 text-center flex flex-col items-center gap-3">
            <p className="text-sm text-[var(--wo-text-muted)]">
              Hələ heç bir Admin hesabı yaradılmayıb.
            </p>
            <Button variant="secondary" onClick={() => setModalOpen(true)}>
              İlk Admini yarat
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[var(--wo-glass-border)] text-xs text-[var(--wo-text-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Təşkilat / Admin</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Plan</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Limit istifadəsi</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Bitmə tarixi</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">İdarəetmə</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--wo-glass-border)]">
                {tenants.map((t) => {
                  const st = t.subscription?.status || t.status;
                  const meta = STATUS_LABELS[st] || { label: st, color: 'text-[var(--wo-text-muted)]' };
                  return (
                    <tr
                      key={t.id}
                      className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[var(--wo-text-primary)]">{t.name}</div>
                        <div className="text-xs text-[var(--wo-text-muted)]">
                          {t.admin ? `${t.admin.fullName} · ${t.admin.email}` : 'Admin təyin edilməyib'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--wo-text-primary)]">
                          {t.subscription?.planName || '—'}
                        </div>
                        {t.overrideCount > 0 && (
                          <div className="text-xs text-red-500 tabular-nums">
                            {t.overrideCount} fərdi məhdudiyyət
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`text-xs font-semibold ${meta.color}`}>{meta.label}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--wo-text-secondary)] tabular-nums whitespace-nowrap">
                        Müəssisə {t.usage.organizations}/
                        {t.subscription
                          ? t.subscription.limits.maxOrganizations < 0
                            ? 'Limitsiz'
                            : t.subscription.limits.maxOrganizations
                          : '—'}{' '}
                        · Sayt {t.usage.websites}/
                        {t.subscription
                          ? t.subscription.limits.maxWebsites < 0
                            ? 'Limitsiz'
                            : t.subscription.limits.maxWebsites
                          : '—'}{' '}
                        · İst. {t.usage.users}/
                        {t.subscription
                          ? t.subscription.limits.maxUsers < 0
                            ? 'Limitsiz'
                            : t.subscription.limits.maxUsers
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--wo-text-muted)] tabular-nums whitespace-nowrap">
                        {t.subscription?.endsAt
                          ? new Date(t.subscription.endsAt).toLocaleDateString('az-AZ')
                          : 'Limitsiz'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          to={`/superadmin/tenants/${t.id}`}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FF4E00] hover:underline whitespace-nowrap"
                        >
                          <span>Ətraflı</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Yeni Admin və Təşkilat"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Ləğv et
            </Button>
            <Button onClick={() => void handleCreate()} loading={saving}>
              Yarat
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <Input
            label="Təşkilat adı"
            placeholder="Məs. Caspian Retail MMC"
            value={tenantName}
            onChange={(e) => setTenantName(e.target.value)}
          />
          <Input
            label="Admin Ad və Soyad"
            placeholder="Məs. Rəşad Əliyev"
            value={adminFullName}
            onChange={(e) => setAdminFullName(e.target.value)}
          />
          <Input
            label="Admin E-poçt"
            type="email"
            placeholder="admin@sirket.az"
            value={adminEmail}
            onChange={(e) => setAdminEmail(e.target.value)}
          />
          <Input
            label="İlkin şifrə (ən azı 8 simvol)"
            type="password"
            value={adminPassword}
            onChange={(e) => setAdminPassword(e.target.value)}
          />
          <Select
            label="Abunəlik planı"
            value={planId}
            onChange={(e) => setPlanId(e.target.value)}
            options={plans.map((p) => ({
              value: p.id,
              label: `${p.name} (${p.price} ${p.currency})`,
            }))}
          />
          <Checkbox
            checked={useTrial}
            onChange={(e) => setUseTrial(e.target.checked)}
            label="Planın sınaq müddətini (Trial) tətbiq et"
          />
        </div>
      </Modal>
    </div>
  );
}
