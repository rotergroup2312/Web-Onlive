import { useId } from 'react';
import { cn } from '../../lib/utils/cn';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  className?: string;
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className,
}: SwitchProps) {
  const id = useId();

  return (
    <div className={cn('flex items-center justify-between gap-3', className)}>
      {(label || description) && (
        <label htmlFor={id} className="flex flex-col cursor-pointer select-none">
          {label && (
            <span className="text-sm font-medium text-[var(--wo-text-primary)]">{label}</span>
          )}
          {description && (
            <span className="text-xs text-[var(--wo-text-muted)]">{description}</span>
          )}
        </label>
      )}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 cursor-pointer disabled:opacity-50',
          checked
            ? 'bg-[#FF4E00] shadow-[0_0_12px_rgba(255,78,0,0.4)]'
            : 'bg-black/20 dark:bg-white/15 border border-[var(--wo-glass-border)]'
        )}
      >
        <span
          className={cn(
            'inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200',
            checked ? 'translate-x-5' : 'translate-x-0.5'
          )}
        />
      </button>
    </div>
  );
}
