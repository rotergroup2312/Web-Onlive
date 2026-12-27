import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils/cn';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, className, id, checked, ...rest },
  ref
) {
  const autoId = useId();
  const cbId = id ?? autoId;

  return (
    <label
      htmlFor={cbId}
      className={cn(
        'inline-flex items-center gap-2.5 cursor-pointer select-none min-h-[36px]',
        rest.disabled && 'opacity-50 cursor-not-allowed',
        className
      )}
    >
      <span className="relative flex items-center justify-center w-5 h-5">
        <input
          ref={ref}
          id={cbId}
          type="checkbox"
          checked={checked}
          className="peer sr-only"
          {...rest}
        />
        <span className="w-5 h-5 rounded-md border border-[var(--wo-glass-border-strong)] bg-[var(--wo-input-bg)] peer-checked:bg-[#FF4E00] peer-checked:border-[#FF4E00] peer-focus-visible:ring-2 peer-focus-visible:ring-[#FF4E00] transition-colors flex items-center justify-center">
          <Check className="w-3.5 h-3.5 text-white opacity-0 peer-checked:opacity-100 transition-opacity" />
        </span>
      </span>
      {label && <span className="text-sm text-[var(--wo-text-primary)]">{label}</span>}
    </label>
  );
});
