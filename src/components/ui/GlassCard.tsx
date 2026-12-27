import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/utils/cn';

export interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  variant?: 'default' | 'strong' | 'subtle';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  hoverable?: boolean;
}

const paddingMap = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

const variantMap = {
  default: 'glass-surface',
  strong: 'glass-surface-strong',
  subtle: 'glass-surface-subtle',
};

export function GlassCard({
  children,
  className,
  variant = 'default',
  padding = 'md',
  hoverable = false,
  ...rest
}: GlassCardProps) {
  return (
    <div
      className={cn(
        'rounded-3xl transition-colors duration-200',
        variantMap[variant],
        paddingMap[padding],
        hoverable && 'hover:border-[var(--wo-glass-border-strong)]',
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
