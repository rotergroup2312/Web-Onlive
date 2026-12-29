import { Infinity as InfinityIcon } from 'lucide-react';
import { cn } from '../../lib/utils/cn';

interface BrandLogoProps {
  showText?: boolean;
  size?: 'md' | 'lg';
  className?: string;
}

export function BrandLogo({
  showText = true,
  size = 'md',
  className,
}: BrandLogoProps) {
  const isLarge = size === 'lg';

  return (
    <span className={cn('inline-flex items-center gap-3 min-w-0', className)}>
      <span
        className={cn(
          'rounded-2xl bg-gradient-to-tr from-[#FF4E00] to-[#ff8c42] flex items-center justify-center text-white shrink-0',
          isLarge
            ? 'w-12 h-12 shadow-[0_10px_28px_rgba(255,78,0,0.42)]'
            : 'w-11 h-11 shadow-[0_6px_18px_rgba(255,78,0,0.38)]'
        )}
      >
        <InfinityIcon
          className={isLarge ? 'w-6 h-6' : 'w-5 h-5'}
          aria-hidden="true"
        />
      </span>
      {showText && (
        <span
          className={cn(
            'font-bold tracking-tight text-[var(--wo-text-primary)] whitespace-nowrap truncate',
            isLarge ? 'text-xl sm:text-2xl' : 'text-base'
          )}
        >
          Web Onlive
        </span>
      )}
    </span>
  );
}
