import { useCallback, useEffect, useState } from 'react';
import { Crown, HardDrive, Building2, Globe, Users, ShieldOff, RefreshCw, Lock } from 'lucide-react';
import { Button, GlassCard, Skeleton, toast } from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import {
  fetchTenantAvailablePermissions,
  fetchTenantSubscription,
} from '../services/saasApi';
import type { PermissionCatalogItem, SubscriptionSummaryDto } from '../types';

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  TRIAL: { label: 'Sınaq müddəti', className: 'text-sky-600 dark:text-sky-400' },
  ACTIVE: { label: 'Aktiv', className: 'text-emerald-600 dark:text-emerald-400' },
  GRACE: { label: 'Güzəşt müddəti', className: 'text-orange-600 dark:text-orange-400' },
  READ_ONLY: { label: 'Yalnız oxuma rejimi', className: 'text-red-600 dark:text-red-400' },
  SUSPENDED: { label: 'Dayandırılıb', className: 'text-red-600 dark:text-red-400' },
};

const DURATION_LABELS: Record<string, string> = {
  DAY: 'günlük',
  MONTH: 'aylıq',
  YEAR: 'illik',
  UNLIMITED: 'limitsiz',
};

function UsageRow({
  label,
  current,
  max,
  unit = '',
  icon: Icon,
}: {
  label: string;
  current: number;
  max: number;
  unit?: string;
  icon: typeof Users;
}) {
  const unlimited = max < 0;
  const pct = unlimited ? 0 : max === 0 ? 100 : Math.min(100, Math.round((current / max) * 100));
  const overLimit = !unlimited && current >= max;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 text-[var(--wo-text-secondary)] font-medium">
          <Icon className="w-4 h-4 text-[#FF4E00]" aria-hidden="true" />
          {label}
        </span>
        <span
          className={`tabular-nums font-semibold ${
            overLimit ? 'text-red-600 dark:text-red-400' : 'text-[var(--wo-text-primary)]'
          }`}
        >
          {current}
          {unit} / {unlimited ? 'Limitsiz' : `${max}${unit}`}
        </span>
      </div>
      {!unlimited && (
        <div className="h-2 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              overLimit ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-[#FF4E00]'
            }`}
            style={{ width: `${Math.max(2, pct)}%` }}
          />
        </div>
      )}
      {overLimit && (
        <span className="text-xs text-red-600 dark:text-red-400">
          Limitə çatılıb. Mövcud məlumatlar qorunur, yeni qeyd yaratmaq müvəqqəti bloklanıb.
        </span>
      )}
    </div>
  );
}

export default function AdminSubscriptionPage() {
  const setSaasContext = useAuthStore((s) => s.setSaasContext);
  const [loading, setLoading] = useState(true);
  const [subscription, setSubscription] = useState<SubscriptionSummaryDto | null>(null);
  const [deniedCodes, setDeniedCodes] = useState<string[]>([]);
  const [permissionsVersion, setPermissionsVersion] = useState<number>(1);
  const [availablePermissions, setAvailablePermissions] = useState<PermissionCatalogItem[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [subRes, permRes] = await Promise.all([
        fetchTenantSubscription(),
        fetchTenantAvailablePermissions(),
      ]);
      setSubscription(subRes.subscription);
      setDeniedCodes(subRes.deniedOverrideCodes);
      setPermissionsVersion(subRes.permissionsVersion);
      setAvailablePermissions(permRes.items);
      setSaasContext({
        subscription: subRes.subscription,
        deniedOverrideCodes: subRes.deniedOverrideCodes,
        permissionsVersion: subRes.permissionsVersion,
      });
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Abunəlik məlumatlarını yükləmək alınmadı.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [setSaasContext]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-9 w-64" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Skeleton className="h-60 rounded-3xl" />
          <Skeleton className="h-60 rounded-3xl" />
        </div>
        <Skeleton className="h-48 rounded-3xl" />
      </div>
    );
  }

  const statusMeta = subscription
    ? STATUS_LABELS[subscription.status] ?? {
        label: subscription.status,
        className: 'text-[var(--wo-text-secondary)]',
      }
    : null;

  const groupedByModule = availablePermissions.reduce<
    Record<string, { label: string; count: number; screens: Set<string> }>
  >((acc, item) => {
    if (!acc[item.moduleKey]) {
      acc[item.moduleKey] = {
        label: item.moduleLabel,
        count: 0,
        screens: new Set(),
      };
    }
    acc[item.moduleKey].count += 1;
    acc[item.moduleKey].screens.add(item.screenLabel);
    return acc;
  }, {});

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
            Abunəlik və Plan
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Aktiv planınız, istifadə limitləri və icazə əhatə dairəsi.
          </p>
        </div>
        <Button variant="secondary" onClick={() => void loadData()}>
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Yenilə</span>
        </Button>
      </div>

      {!subscription ? (
        <GlassCard className="p-8 text-center">
          <Crown className="w-10 h-10 text-[#FF4E00] mx-auto mb-3" aria-hidden="true" />
          <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">
            Aktiv plan təyin edilməyib
          </h2>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1.5 max-w-md mx-auto">
            Təşkilatınıza plan təyin olunması və limitlərin açılması üçün SuperAdmin ilə əlaqə saxlayın.
          </p>
        </GlassCard>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <GlassCard className="flex flex-col justify-between gap-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-[var(--wo-text-muted)]">
                    <Crown className="w-4 h-4 text-[#FF4E00]" aria-hidden="true" />
                    <span>Cari plan</span>
                    <span>·</span>
                    <span className={`font-semibold ${statusMeta?.className ?? ''}`}>
                      {statusMeta?.label}
                    </span>
                  </div>
                  <h2 className="text-2xl font-bold text-[var(--wo-text-primary)] mt-2">
                    {subscription.planName}
                  </h2>
                  <p className="text-sm text-[var(--wo-text-secondary)] mt-1 tabular-nums">
                    {subscription.price} {subscription.currency} ·{' '}
                    {subscription.durationUnit === 'UNLIMITED'
                      ? 'Limitsiz müddət'
                      : `${subscription.durationValue} ${DURATION_LABELS[subscription.durationUnit] ?? subscription.durationUnit}`}
                  </p>
                </div>
                {subscription.readOnly && (
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                    <Lock className="w-4 h-4" aria-hidden="true" />
                    Yalnız oxuma
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4 pt-4 border-t border-[var(--wo-glass-border)] text-sm">
                <div>
                  <p className="text-xs text-[var(--wo-text-muted)]">Başlanğıc tarixi</p>
                  <p className="font-semibold text-[var(--wo-text-primary)] tabular-nums mt-0.5">
                    {new Date(subscription.startsAt).toLocaleDateString('az-AZ')}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--wo-text-muted)]">Bitmə tarixi</p>
                  <p className="font-semibold text-[var(--wo-text-primary)] tabular-nums mt-0.5">
                    {subscription.endsAt
                      ? new Date(subscription.endsAt).toLocaleDateString('az-AZ')
                      : 'Limitsiz'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--wo-text-muted)]">Qalan gün</p>
                  <p className="font-semibold text-[var(--wo-text-primary)] tabular-nums mt-0.5">
                    {subscription.daysRemaining === null
                      ? 'Limitsiz'
                      : subscription.daysRemaining > 0
                        ? `${subscription.daysRemaining} gün`
                        : 'Müddət bitib'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--wo-text-muted)]">İcazə versiyası</p>
                  <p className="font-semibold text-[var(--wo-text-primary)] tabular-nums mt-0.5">
                    v{permissionsVersion}
                  </p>
                </div>
              </div>

              {subscription.status === 'GRACE' && (
                <p className="text-xs text-orange-700 dark:text-orange-300 border-t border-orange-500/25 pt-3">
                  Güzəşt müddətində qalan gün:{' '}
                  <strong className="tabular-nums">{subscription.graceDaysRemaining ?? 0}</strong>.
                  Müddət bitdikdən sonra hesab yalnız oxuma rejiminə keçəcək, məlumatlarınız silinməyəcək.
                </p>
              )}

              {subscription.suspendReason && (
                <p className="text-xs text-red-700 dark:text-red-300 border-t border-red-500/25 pt-3">
                  Dayandırma səbəbi: <strong>{subscription.suspendReason}</strong>
                </p>
              )}
            </GlassCard>

            <GlassCard className="flex flex-col gap-5">
              <div>
                <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
                  Limitlərdən istifadə
                </h2>
                <p className="text-xs text-[var(--wo-text-muted)] mt-0.5">
                  Plan kiçildildikdə mövcud artıq qeydlər saxlanılır, yalnız yenisi əlavə edilmir.
                </p>
              </div>
              <div className="flex flex-col gap-4">
                <UsageRow
                  label="Müəssisələr"
                  current={subscription.usage.organizations}
                  max={subscription.limits.maxOrganizations}
                  icon={Building2}
                />
                <UsageRow
                  label="Saytlar"
                  current={subscription.usage.websites}
                  max={subscription.limits.maxWebsites}
                  icon={Globe}
                />
                <UsageRow
                  label="İstifadəçilər"
                  current={subscription.usage.users}
                  max={subscription.limits.maxUsers}
                  icon={Users}
                />
                <UsageRow
                  label="Yaddaş həcmi"
                  current={subscription.usage.storageMb}
                  max={subscription.limits.maxStorageMb}
                  unit=" MB"
                  icon={HardDrive}
                />
              </div>
            </GlassCard>
          </div>

          <GlassCard className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
                  Plan üzrə əlçatan modullar və icazələr
                </h2>
                <p className="text-xs text-[var(--wo-text-muted)] mt-0.5 tabular-nums">
                  Cəmi aktiv icazə sayı: {availablePermissions.length}
                </p>
              </div>
            </div>

            {Object.keys(groupedByModule).length === 0 ? (
              <p className="text-sm text-[var(--wo-text-muted)] py-4">
                Hazırda plana daxil olan aktiv icazə yoxdur.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {Object.entries(groupedByModule).map(([key, mod]) => (
                  <div
                    key={key}
                    className="rounded-2xl border border-[var(--wo-glass-border)] p-4 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--wo-text-primary)]">
                        {mod.label}
                      </span>
                      <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
                        {mod.count} icazə
                      </span>
                    </div>
                    <p className="text-xs text-[var(--wo-text-muted)] leading-relaxed">
                      {Array.from(mod.screens).join(' · ')}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {deniedCodes.length > 0 && (
              <div className="mt-2 pt-4 border-t border-[var(--wo-glass-border)]">
                <div className="flex items-center gap-2 text-xs font-semibold text-red-600 dark:text-red-400 mb-2">
                  <ShieldOff className="w-4 h-4" aria-hidden="true" />
                  <span>
                    SuperAdmin tərəfindən məhdudlaşdırılmış icazələr ({deniedCodes.length})
                  </span>
                </div>
                <p className="text-xs font-mono text-[var(--wo-text-muted)] leading-relaxed break-words">
                  {deniedCodes.join(' · ')}
                </p>
              </div>
            )}
          </GlassCard>
        </>
      )}
    </div>
  );
}
