import type { ReactNode } from 'react';
import { cn } from '../../lib/utils/cn';

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

export interface BadgeProps {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral:
    'bg-black/5 dark:bg-white/8 text-[var(--wo-text-secondary)] border-[var(--wo-glass-border)]',
  brand:
    'bg-[#FF4E00]/12 text-[#d93d00] dark:text-[#ff9c75] border-[#FF4E00]/25',
  success:
    'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
  warning:
    'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
  danger:
    'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/25',
  info:
    'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
};

export function Badge({ children, tone = 'neutral', className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0',
        toneClasses[tone],
        className
      )}
    >
      {children}
    </span>
  );
}
