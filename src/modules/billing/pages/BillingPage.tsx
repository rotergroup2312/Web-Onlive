import { Check, Crown } from 'lucide-react';
import type { PlanTier } from '../../../lib/rbac/types';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { useAudit } from '../../../lib/audit/useAudit';
import { formatCurrencyAZN } from '../../../lib/utils/format';
import { Badge, Button, GlassCard, toast } from '../../../components/ui';

const PLANS: {
  id: PlanTier;
  name: string;
  price: number;
  audience: string;
  features: string[];
}[] = [
  {
    id: 'starter',
    name: 'Starter',
    price: 49,
    audience: 'Kiçik biznes və fərdi sahibkarlar üçün',
    features: ['1 veb sayt və SSL', 'Müştərilər və Sifarişlər', 'WhatsApp sifariş bağlantısı'],
  },
  {
    id: 'growth',
    name: 'Growth',
    price: 129,
    audience: 'Böyüyən komandalar üçün',
    features: ['3 veb sayt', 'CRM Boru Xətti və Lidlər', 'SMM Planlayıcı və Analitika'],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 249,
    audience: 'Çoxfiliallı müəssisələr üçün',
    features: ['Limitsiz sayt və filial', 'İş Axını Mühərriki və HR', 'Prioritet 24/7 dəstək'],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    price: 490,
    audience: 'Holdinq və korporativ qruplar üçün',
    features: ['Fərdi SLA və API kvotası', 'Xüsusi ERP inteqrasiyası', 'Ayrılmış menecer'],
  },
];

export default function BillingPage() {
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const upgradeActivePlan = useAuthStore((s) => s.upgradeActivePlan);
  const { logAction } = useAudit();

  const handleSelectPlan = (tier: PlanTier) => {
    upgradeActivePlan(tier);
    logAction({
      module: 'billing',
      action: 'plan_change',
      target: `${activeOrg.name} → ${tier.toUpperCase()}`,
      severity: 'warning',
    });
    toast(`${activeOrg.name} üçün ${tier.toUpperCase()} planı aktiv edildi`, 'success');
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Abunəlik və Ödənişlər
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Aktiv təşkilat: <strong className="text-[var(--wo-text-primary)]">{activeOrg.name}</strong> · Cari plan: <strong className="text-[#FF4E00] uppercase">{activeOrg.plan}</strong>
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {PLANS.map((plan) => {
          const isCurrent = activeOrg.plan === plan.id;
          return (
            <GlassCard
              key={plan.id}
              className="flex flex-col justify-between gap-5"
              variant={isCurrent ? 'strong' : 'default'}
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-lg font-bold text-[var(--wo-text-primary)] flex items-center gap-2">
                    <Crown className="w-4 h-4 text-[#FF4E00]" />
                    {plan.name}
                  </span>
                  {isCurrent && <Badge tone="brand">Cari plan</Badge>}
                </div>
                <p className="text-xs text-[var(--wo-text-muted)]">{plan.audience}</p>
                <div className="pt-1">
                  <span className="text-3xl font-bold text-[var(--wo-text-primary)] tabular-nums">
                    {formatCurrencyAZN(plan.price)}
                  </span>
                  <span className="text-xs text-[var(--wo-text-muted)]"> / ay</span>
                </div>
                <ul className="flex flex-col gap-2 pt-2 border-t border-[var(--wo-glass-border)] text-xs text-[var(--wo-text-secondary)]">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Button
                variant={isCurrent ? 'secondary' : 'primary'}
                disabled={isCurrent}
                onClick={() => handleSelectPlan(plan.id)}
              >
                {isCurrent ? 'Aktivdir' : 'Planı seç'}
              </Button>
            </GlassCard>
          );
        })}
      </div>
    </div>
  );
}
