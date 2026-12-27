import { create } from 'zustand';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import { cn } from '../../lib/utils/cn';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface ToastState {
  toasts: ToastItem[];
  push: (toast: Omit<ToastItem, 'id'>) => void;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, 4200);
  },
  dismiss: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

export function toast(title: string, tone: ToastTone = 'success', description?: string) {
  useToastStore.getState().push({ title, tone, description });
}

const iconMap = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

const accentMap = {
  success: 'text-emerald-500',
  error: 'text-red-500',
  warning: 'text-amber-500',
  info: 'text-sky-500',
};

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-24 lg:bottom-6 right-4 z-[120] flex flex-col gap-2.5 w-[min(360px,calc(100vw-2rem))]"
    >
      {toasts.map((item) => {
        const Icon = iconMap[item.tone];
        return (
          <div
            key={item.id}
            className="glass-surface-strong rounded-2xl p-4 flex items-start gap-3 shadow-2xl"
          >
            <Icon className={cn('w-5 h-5 shrink-0 mt-0.5', accentMap[item.tone])} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--wo-text-primary)]">{item.title}</p>
              {item.description && (
                <p className="text-xs text-[var(--wo-text-muted)] mt-0.5">{item.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Bildirişi bağla"
              className="text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] p-1 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
