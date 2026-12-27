import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { evaluateSubscriptionLifecycle, type ExpirationAlertType } from './saasRules';
import { dispatchNotification } from './notificationService';

const ALERT_COPY: Record<
  ExpirationAlertType,
  (planName: string, days: number | null, graceDays: number | null) => {
    title: string;
    message: string;
  }
> = {
  SUBSCRIPTION_EXPIRING_7D: (planName) => ({
    title: 'Abunəliyin bitməsinə 7 gün qaldı',
    message: `"${planName}" abunəlik planınızın müddəti 7 gün sonra bitəcək. Fasiləsiz istifadə üçün planınızı yeniləyin.`,
  }),
  SUBSCRIPTION_EXPIRING_3D: (planName) => ({
    title: 'Abunəliyin bitməsinə 3 gün qaldı',
    message: `"${planName}" abunəlik planınızın müddəti 3 gün sonra bitəcək. Zəhmət olmasa müddəti uzadın.`,
  }),
  SUBSCRIPTION_EXPIRING_1D: (planName) => ({
    title: 'Abunəliyin bitməsinə 1 gün qaldı',
    message: `"${planName}" abunəlik planınız sabah bitir. Bitdikdən sonra 7 günlük güzəşt müddəti başlayacaq.`,
  }),
  SUBSCRIPTION_GRACE: (planName, _d, graceDays) => ({
    title: 'Güzəşt müddəti aktivdir',
    message: `"${planName}" planının müddəti bitib. 7 günlük güzəşt müddətindən ${graceDays ?? 7} gün qalıb; sonra hesab yalnız oxuma rejiminə keçəcək. Məlumatlarınız silinmir.`,
  }),
  SUBSCRIPTION_READ_ONLY: (planName) => ({
    title: 'Hesab yalnız oxuma rejiminə keçdi',
    message: `"${planName}" planı və 7 günlük güzəşt müddəti bitdi. Məlumatlarınız qorunur və baxış/ixrac aktivdir, lakin yeni qeyd və dəyişikliklər dayandırılıb.`,
  }),
};

export interface LifecycleCheckSummary {
  checkedCount: number;
  transitionedCount: number;
  notificationsCreated: number;
}

export async function runSubscriptionLifecycleCheck(
  now: Date = new Date()
): Promise<LifecycleCheckSummary> {
  await bootstrapDatabase();

  const subs = await prisma.adminSubscription.findMany({
    where: {
      isCurrent: true,
      status: { not: 'SUSPENDED' },
    },
    include: {
      plan: { select: { name: true } },
      adminUser: { select: { id: true, email: true, fullName: true } },
    },
  });

  let transitionedCount = 0;
  let notificationsCreated = 0;

  for (const sub of subs) {
    const lifecycle = evaluateSubscriptionLifecycle(sub, now);

    if (lifecycle.status !== sub.status) {
      await prisma.adminSubscription.update({
        where: { id: sub.id },
        data: {
          status: lifecycle.status,
          graceEndsAt: lifecycle.graceEndsAt,
        },
      });
      transitionedCount++;
    }

    if (lifecycle.alertType) {
      const copy = ALERT_COPY[lifecycle.alertType](
        sub.plan.name,
        lifecycle.daysRemaining,
        lifecycle.graceDaysRemaining
      );
      const cycleKey = sub.endsAt ? sub.endsAt.toISOString().slice(0, 10) : 'none';
      const dedupeKey = `${lifecycle.alertType}:${sub.id}:${cycleKey}`;

      const res = await dispatchNotification({
        tenantId: sub.tenantId,
        userId: sub.adminUser.id,
        recipientEmail: sub.adminUser.email,
        type: lifecycle.alertType,
        title: copy.title,
        message: copy.message,
        channel: 'BOTH',
        dedupeKey,
        metadata: {
          subscriptionId: sub.id,
          planName: sub.plan.name,
          daysRemaining: lifecycle.daysRemaining,
          graceDaysRemaining: lifecycle.graceDaysRemaining,
        },
      });
      if (res.created) notificationsCreated++;
    }
  }

  return {
    checkedCount: subs.length,
    transitionedCount,
    notificationsCreated,
  };
}

let schedulerStarted = false;

export function startSubscriptionLifecycleScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
  setTimeout(() => {
    runSubscriptionLifecycleCheck().catch(() => {});
  }, 15_000);

  const timer = setInterval(() => {
    runSubscriptionLifecycleCheck().catch(() => {});
  }, SIX_HOURS_MS);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}
