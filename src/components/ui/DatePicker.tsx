import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { Calendar } from 'lucide-react';
import { cn } from '../../lib/utils/cn';

export interface DatePickerProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  error?: string;
}

export const DatePicker = forwardRef<HTMLInputElement, DatePickerProps>(function DatePicker(
  { label, error, className, id, ...rest },
  ref
) {
  const autoId = useId();
  const pickerId = id ?? autoId;

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label
          htmlFor={pickerId}
          className="text-xs font-semibold text-[var(--wo-text-secondary)]"
        >
          {label}
          {rest.required && <span className="text-[#FF4E00] ml-1">*</span>}
        </label>
      )}
      <div className="relative flex items-center">
        <Calendar
          className="w-4 h-4 text-[var(--wo-text-muted)] absolute left-3.5 pointer-events-none"
          aria-hidden="true"
        />
        <input
          ref={ref}
          id={pickerId}
          type="date"
          className={cn(
            'glass-input w-full min-h-[44px] rounded-2xl pl-10 pr-4 py-2.5 text-sm tabular-nums',
            error && 'border-red-500',
            className
          )}
          {...rest}
        />
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-500 font-medium">
          {error}
        </p>
      )}
    </div>
  );
});
