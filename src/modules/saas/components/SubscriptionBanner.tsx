import { Link } from 'react-router-dom';
import { AlertTriangle, Lock, Clock } from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';

export function SubscriptionBanner() {
  const role = useAuthStore((s) => s.user.role);
  const sub = useAuthStore((s) => s.subscription);

  if (role === 'SuperAdmin' || !sub) return null;

  if (sub.status === 'SUSPENDED') {
    return (
      <div
        role="alert"
        className="mb-5 rounded-2xl border border-red-500/35 bg-red-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-red-700 dark:text-red-300"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-snug">
            <strong>Abunəlik dayandırılıb.</strong> Məlumatlarınız qorunur, lakin dəyişikliklər bloklanıb.
            {sub.suspendReason ? ` Səbəb: ${sub.suspendReason}` : ''}
          </p>
        </div>
        <Link
          to="/admin/subscription"
          className="text-xs font-semibold underline whitespace-nowrap shrink-0"
        >
          Ətraflı bax
        </Link>
      </div>
    );
  }

  if (sub.readOnly || sub.status === 'READ_ONLY') {
    return (
      <div
        role="alert"
        className="mb-5 rounded-2xl border border-red-500/35 bg-red-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-red-700 dark:text-red-300"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-snug">
            <strong>Hesab yalnız oxuma rejimindədir.</strong> Abunəlik və 7 günlük güzəşt müddəti bitib — məlumatlarınız silinmir, baxış və ixrac aktivdir, yeni qeyd və redaktə dayandırılıb.
          </p>
        </div>
        <Link
          to="/admin/subscription"
          className="text-xs font-semibold underline whitespace-nowrap shrink-0"
        >
          Planı yenilə
        </Link>
      </div>
    );
  }

  if (sub.status === 'GRACE') {
    return (
      <div
        role="alert"
        className="mb-5 rounded-2xl border border-orange-500/35 bg-orange-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-orange-700 dark:text-orange-300"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-snug">
            <strong>Güzəşt müddəti aktivdir.</strong> Planınızın müddəti bitib;{' '}
            <span className="tabular-nums font-semibold">
              {sub.graceDaysRemaining ?? 0} gün
            </span>{' '}
            sonra hesab yalnız oxuma rejiminə keçəcək.
          </p>
        </div>
        <Link
          to="/admin/subscription"
          className="text-xs font-semibold underline whitespace-nowrap shrink-0"
        >
          Abunəliyi yoxla
        </Link>
      </div>
    );
  }

  if (sub.daysRemaining !== null && sub.daysRemaining <= 7) {
    return (
      <div
        role="status"
        className="mb-5 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-800 dark:text-amber-300"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-snug">
            <strong>{sub.planName}</strong> planının bitməsinə{' '}
            <span className="tabular-nums font-semibold">{sub.daysRemaining} gün</span> qalıb.
          </p>
        </div>
        <Link
          to="/admin/subscription"
          className="text-xs font-semibold underline whitespace-nowrap shrink-0"
        >
          Abunəliyə bax
        </Link>
      </div>
    );
  }

  return null;
}
