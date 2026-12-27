import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[#FF4E00] hover:bg-[#e03f00] active:bg-[#ba3100] text-white shadow-[0_6px_20px_rgba(255,78,0,0.34),inset_0_1px_0_rgba(255,255,255,0.28)] border border-transparent',
  secondary:
    'glass-surface-subtle text-[var(--wo-text-primary)] hover:border-[var(--wo-glass-border-strong)] hover:bg-[var(--wo-glass-bg)]',
  ghost:
    'bg-transparent text-[var(--wo-text-secondary)] hover:text-[#FF4E00] hover:bg-[#FF4E00]/10 border border-transparent',
  danger:
    'bg-red-600 hover:bg-red-700 active:bg-red-800 text-white shadow-[0_4px_14px_rgba(220,38,38,0.3)] border border-transparent',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-[38px] px-3.5 py-2 text-xs rounded-xl gap-2',
  md: 'min-h-[44px] px-5 py-2.5 text-sm rounded-2xl gap-2.5',
  lg: 'min-h-[48px] px-6 py-3 text-sm rounded-2xl gap-2.5',
  icon: 'w-11 h-11 p-0 rounded-2xl justify-center items-center',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    leftIcon,
    rightIcon,
    className,
    disabled,
    children,
    type = 'button',
    ...rest
  },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center font-semibold leading-none whitespace-nowrap shrink-0 cursor-pointer transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]',
        variantClasses[variant],
        sizeClasses[size],
        className
      )}
      {...rest}
    >
      {loading ? (
        <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        leftIcon && <span className="inline-flex items-center justify-center shrink-0">{leftIcon}</span>
      )}
      {children}
      {!loading && rightIcon && (
        <span className="inline-flex items-center justify-center shrink-0">{rightIcon}</span>
      )}
    </button>
  );
});
