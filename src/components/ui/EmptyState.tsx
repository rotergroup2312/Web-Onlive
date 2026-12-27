import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { cn } from '../../lib/utils/cn';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center py-12 px-6 gap-3',
        className
      )}
    >
      <div className="w-14 h-14 rounded-2xl bg-[#FF4E00]/12 text-[#FF4E00] flex items-center justify-center">
        {icon ?? <Inbox className="w-7 h-7" />}
      </div>
      <div className="max-w-sm">
        <h3 className="text-base font-bold text-[var(--wo-text-primary)]">{title}</h3>
        {description && (
          <p className="text-xs text-[var(--wo-text-muted)] mt-1 leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
