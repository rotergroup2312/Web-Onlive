import { forwardRef, useId, type TextareaHTMLAttributes } from 'react';
import { cn } from '../../lib/utils/cn';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, hint, className, id, rows = 3, ...rest },
  ref
) {
  const autoId = useId();
  const areaId = id ?? autoId;

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label
          htmlFor={areaId}
          className="text-xs font-semibold text-[var(--wo-text-secondary)]"
        >
          {label}
          {rest.required && <span className="text-[#FF4E00] ml-1">*</span>}
        </label>
      )}
      <textarea
        ref={ref}
        id={areaId}
        rows={rows}
        aria-invalid={Boolean(error)}
        className={cn(
          'glass-input w-full rounded-2xl px-4 py-3 text-sm placeholder:text-[var(--wo-text-muted)]/75 resize-y',
          error && 'border-red-500',
          className
        )}
        {...rest}
      />
      {error && (
        <p role="alert" className="text-xs text-red-500 font-medium">
          {error}
        </p>
      )}
      {!error && hint && <p className="text-xs text-[var(--wo-text-muted)]">{hint}</p>}
    </div>
  );
});
