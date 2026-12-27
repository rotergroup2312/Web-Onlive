import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../lib/utils/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, leftIcon, rightSlot, className, id, ...rest },
  ref
) {
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label
          htmlFor={inputId}
          className="text-xs font-semibold text-[var(--wo-text-secondary)]"
        >
          {label}
          {rest.required && <span className="text-[#FF4E00] ml-1">*</span>}
        </label>
      )}
      <div className="relative flex items-center">
        {leftIcon && (
          <span
            className="absolute left-3.5 z-10 text-[var(--wo-text-muted)] pointer-events-none flex items-center justify-center"
            aria-hidden="true"
          >
            {leftIcon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined}
          className={cn(
            'glass-input w-full min-h-[44px] rounded-2xl px-4 py-2.5 text-sm placeholder:text-[var(--wo-text-muted)]/75',
            leftIcon && 'pl-11',
            rightSlot && 'pr-11',
            error && 'border-red-500 focus:border-red-500',
            className
          )}
          {...rest}
        />
        {rightSlot && (
          <span className="absolute right-3.5 z-10 flex items-center justify-center">
            {rightSlot}
          </span>
        )}
      </div>
      {error && (
        <p id={`${inputId}-error`} role="alert" className="text-xs text-red-500 font-medium">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={`${inputId}-hint`} className="text-xs text-[var(--wo-text-muted)]">
          {hint}
        </p>
      )}
    </div>
  );
});
