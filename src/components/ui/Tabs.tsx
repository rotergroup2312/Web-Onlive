import type { ReactNode } from 'react';
import { cn } from '../../lib/utils/cn';

export interface TabItem {
  id: string;
  label: string;
  count?: number;
  icon?: ReactNode;
}

export interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
}

export function Tabs({ items, activeId, onChange, className }: TabsProps) {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex items-center gap-1.5 p-1.5 rounded-2xl glass-surface-subtle overflow-x-auto max-w-full',
        className
      )}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn(
              'min-h-[38px] px-4 py-2 rounded-xl text-xs font-semibold leading-none flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all cursor-pointer',
              active
                ? 'bg-[#FF4E00] text-white shadow-[0_4px_14px_rgba(255,78,0,0.35)]'
                : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/5'
            )}
          >
            {item.icon}
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span
                className={cn(
                  'text-[11px] tabular-nums',
                  active ? 'text-white/90' : 'text-[var(--wo-text-muted)]'
                )}
              >
                ({item.count})
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
