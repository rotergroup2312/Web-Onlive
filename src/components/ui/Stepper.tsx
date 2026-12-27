import { Check } from 'lucide-react';
import { cn } from '../../lib/utils/cn';

export interface StepItem {
  id: string;
  label: string;
  description?: string;
}

export interface StepperProps {
  steps: StepItem[];
  currentStepIndex: number;
  onStepClick?: (index: number) => void;
  className?: string;
}

export function Stepper({
  steps,
  currentStepIndex,
  onStepClick,
  className,
}: StepperProps) {
  return (
    <ol className={cn('flex items-center w-full gap-2 overflow-x-auto py-1', className)}>
      {steps.map((step, idx) => {
        const done = idx < currentStepIndex;
        const active = idx === currentStepIndex;
        const clickable = Boolean(onStepClick);
        return (
          <li key={step.id} className="flex items-center flex-1 min-w-[110px] last:flex-none">
            <button
              type="button"
              disabled={!clickable}
              onClick={() => onStepClick?.(idx)}
              className={cn(
                'flex items-center gap-2.5 text-left transition-opacity',
                clickable ? 'cursor-pointer hover:opacity-90' : 'cursor-default'
              )}
            >
              <span
                className={cn(
                  'w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 transition-colors',
                  done && 'bg-emerald-500 text-white',
                  active && 'bg-[#FF4E00] text-white shadow-[0_4px_12px_rgba(255,78,0,0.4)]',
                  !done &&
                    !active &&
                    'glass-surface-subtle text-[var(--wo-text-muted)]'
                )}
              >
                {done ? <Check className="w-4 h-4" /> : idx + 1}
              </span>
              <span className="flex flex-col min-w-0">
                <span
                  className={cn(
                    'text-xs font-semibold truncate',
                    active || done
                      ? 'text-[var(--wo-text-primary)]'
                      : 'text-[var(--wo-text-muted)]'
                  )}
                >
                  {step.label}
                </span>
                {step.description && (
                  <span className="text-[11px] text-[var(--wo-text-muted)] truncate">
                    {step.description}
                  </span>
                )}
              </span>
            </button>
            {idx < steps.length - 1 && (
              <div
                aria-hidden="true"
                className={cn(
                  'h-0.5 flex-1 mx-2 rounded-full min-w-[16px]',
                  done ? 'bg-emerald-500' : 'bg-[var(--wo-glass-border)]'
                )}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
