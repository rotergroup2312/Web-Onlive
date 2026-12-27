import { Crown, Check, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PlanTier } from '../../lib/rbac/types';
import { useAuthStore } from '../../lib/store/useAuthStore';
import { useAudit } from '../../lib/audit/useAudit';
import { Button, GlassCard, toast } from '../ui';

interface UpgradePlanViewProps {
  moduleName: string;
  requiredPlan: PlanTier;
}

const PLAN_LABELS: Record<PlanTier, string> = {
  starter: 'Starter (49 ₼ / ay)',
  growth: 'Growth (129 ₼ / ay)',
  pro: 'Pro (249 ₼ / ay)',
  enterprise: 'Enterprise (490 ₼ / ay)',
};

const PLAN_FEATURES: Record<PlanTier, string[]> = {
  starter: ['1 veb sayt və domen', 'Əsas ERP və Sifarişlər', 'Standart analitika'],
  growth: ['3 veb sayt', 'CRM Boru Xətti və Lidlər', 'SMM Planlayıcı və WhatsApp Sifariş'],
  pro: ['Limitsiz sayt və filial', 'İş Axını Mühərriki və HR', 'Prioritet texniki dəstək'],
  enterprise: ['Fərdi SLA və API limiti', 'Çox-təşkilatlı konsol', 'Xüsusi inteqrasiyalar'],
};

export function UpgradePlanView({ moduleName, requiredPlan }: UpgradePlanViewProps) {
  const { t } = useTranslation();
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const upgradeActivePlan = useAuthStore((s) => s.upgradeActivePlan);
  const { logAction } = useAudit();

  const handleUpgrade = () => {
    upgradeActivePlan(requiredPlan);
    logAction({
      module: 'billing',
      action: 'plan_upgrade',
      target: `${activeOrg.name} → ${requiredPlan.toUpperCase()}`,
      severity: 'warning',
      details: `"${moduleName}" modulu üçün abunəlik planı yüksəldildi.`,
    });
    toast(`Tarif planı ${requiredPlan.toUpperCase()} səviyyəsinə yüksəldildi`, 'success');
  };

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <GlassCard className="max-w-xl w-full flex flex-col items-center text-center gap-5 py-10">
        <div className="w-16 h-16 rounded-3xl bg-[#FF4E00]/15 text-[#FF4E00] flex items-center justify-center shadow-[0_0_24px_rgba(255,78,0,0.28)]">
          <Crown className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[#FF4E00]">
            {moduleName} · {PLAN_LABELS[requiredPlan]}
          </p>
          <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">
            {t('errors.upgradeTitle')}
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] max-w-md mx-auto leading-relaxed">
            {t('errors.upgradeDesc', { plan: requiredPlan.toUpperCase() })}
          </p>
        </div>

        <div className="w-full max-w-sm text-left glass-surface-subtle rounded-2xl p-4 space-y-2.5">
          {PLAN_FEATURES[requiredPlan].map((feat) => (
            <div key={feat} className="flex items-center gap-2.5 text-sm text-[var(--wo-text-primary)]">
              <Check className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>{feat}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-3 pt-2">
          <Button onClick={handleUpgrade} leftIcon={<Sparkles className="w-4 h-4" />}>
            {t('errors.upgradeNow')} ({PLAN_LABELS[requiredPlan]})
          </Button>
        </div>
      </GlassCard>
    </div>
  );
}
