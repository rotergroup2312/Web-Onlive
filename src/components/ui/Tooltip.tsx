import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/utils/cn';

export interface TooltipProps {
  content: string;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom';
  className?: string;
}

export function Tooltip({ content, children, side = 'top', className }: TooltipProps) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const show = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (side === 'right') {
      setCoords({ top: rect.top + rect.height / 2, left: rect.right + 10 });
    } else if (side === 'bottom') {
      setCoords({ top: rect.bottom + 8, left: rect.left + rect.width / 2 });
    } else {
      setCoords({ top: rect.top - 8, left: rect.left + rect.width / 2 });
    }
  };

  const hide = () => setCoords(null);

  const transformClass =
    side === 'right'
      ? '-translate-y-1/2'
      : side === 'bottom'
      ? '-translate-x-1/2'
      : '-translate-x-1/2 -translate-y-full';

  return (
    <span
      ref={triggerRef}
      className={cn('relative inline-flex items-center justify-center', className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <span
            role="tooltip"
            style={{ top: coords.top, left: coords.left }}
            className={cn(
              'glass-popover pointer-events-none fixed z-[95] px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--wo-text-primary)] whitespace-nowrap',
              transformClass
            )}
          >
            {content}
          </span>,
          document.body
        )}
    </span>
  );
}
