import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/utils/cn';

export interface DropdownProps {
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  className?: string;
  panelClassName?: string;
}

interface PanelPosition {
  top: number;
  left: number;
  maxHeight: number;
}

export function Dropdown({
  trigger,
  children,
  align = 'right',
  className,
  panelClassName,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<PanelPosition | null>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 8;
    const margin = 12;
    const top = rect.bottom + gap;
    const maxHeight = Math.max(200, window.innerHeight - top - margin);

    const measuredWidth = panelRef.current?.offsetWidth || 280;
    const effectiveWidth = Math.min(measuredWidth, window.innerWidth - margin * 2);

    const desiredLeft =
      align === 'left' ? rect.left : rect.right - effectiveWidth;
    const maxLeft = Math.max(margin, window.innerWidth - effectiveWidth - margin);
    const left = Math.max(margin, Math.min(desiredLeft, maxLeft));

    setPos({ top, left, maxHeight });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    return () => cancelAnimationFrame(raf);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePosition]);

  return (
    <div className={cn('relative inline-flex max-w-full', className)}>
      <div
        ref={triggerRef}
        className="w-full min-w-0 flex"
        onClick={() => setOpen((o) => !o)}
      >
        {trigger}
      </div>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            style={{
              top: pos?.top ?? -9999,
              left: pos?.left ?? -9999,
              maxHeight: pos?.maxHeight ?? 480,
              visibility: pos ? 'visible' : 'hidden',
            }}
            className={cn(
              'glass-popover fixed z-[90] min-w-[220px] max-w-[calc(100vw-24px)] rounded-2xl p-2 overflow-y-auto',
              panelClassName
            )}
          >
            {children(() => setOpen(false))}
          </div>,
          document.body
        )}
    </div>
  );
}
