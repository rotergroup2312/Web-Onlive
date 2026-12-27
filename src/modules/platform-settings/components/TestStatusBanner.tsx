import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { cn } from '../../../lib/utils/cn';
import type { TestStatus } from '../types';

interface TestStatusBannerProps {
  status: TestStatus;
  message: string | null;
  testedAt: string | null;
  latencyMs?: number | null;
}

export function formatAzDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('az-AZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TestStatusBanner({
  status,
  message,
  testedAt,
  latencyMs,
}: TestStatusBannerProps) {
  if (status === 'UNTESTED' && !message) {
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--wo-glass-border)] bg-black/5 dark:bg-white/[0.03] px-4 py-3 text-xs text-[var(--wo-text-muted)]">
        <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Bu konfiqurasiya hələ yoxlanılmayıb. Dəyişiklikləri saxlayıb bağlantı testi icra edə bilərsiniz.</span>
      </div>
    );
  }

  const isOk = status === 'OK';
  return (
    <div
      className={cn(
        'flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-xs',
        isOk
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        {isOk ? (
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        ) : (
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="font-semibold">
            {isOk ? 'Son test uğurlu oldu' : 'Son test uğursuz oldu'}
          </span>
          {message && <span className="break-words opacity-90">{message}</span>}
        </div>
      </div>
      <div className="flex flex-col items-end shrink-0 text-[11px] opacity-80 tabular-nums">
        <span>{formatAzDateTime(testedAt)}</span>
        {typeof latencyMs === 'number' && <span>{latencyMs} ms</span>}
      </div>
    </div>
  );
}
