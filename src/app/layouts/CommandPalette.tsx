import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, ArrowRight, CornerDownLeft } from 'lucide-react';
import { moduleRegistry } from '../../lib/module-registry/registry';
import {
  filterAccessibleModules,
  searchModules,
} from '../../lib/module-registry/helpers';
import { useAuthStore } from '../../lib/store/useAuthStore';
import { cn } from '../../lib/utils/cn';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const featureFlags = useAuthStore((s) => s.featureFlags);
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());
  const effectiveCategoryId = activeWebsite?.categoryId || activeOrg.categoryId;
  const effectiveSubCategoryId =
    activeWebsite?.subCategoryId || activeOrg.subCategoryId;

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const accessible = useMemo(
    () =>
      filterAccessibleModules(
        moduleRegistry,
        user.role,
        user.customPermissions,
        featureFlags,
        {
          categoryId: effectiveCategoryId,
          subCategoryId: effectiveSubCategoryId,
        }
      ),
    [
      user.role,
      user.customPermissions,
      featureFlags,
      effectiveCategoryId,
      effectiveSubCategoryId,
    ]
  );

  const results = useMemo(
    () => searchModules(accessible, query, (k) => t(k)),
    [accessible, query, t]
  );

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(results.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && results[selectedIndex]) {
        e.preventDefault();
        navigate(results[selectedIndex].route);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, results, selectedIndex, navigate]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('app.commandPaletteTitle')}
      className="fixed inset-0 z-[110] flex items-start justify-center pt-[10vh] px-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-surface-strong w-full max-w-xl rounded-3xl overflow-hidden shadow-2xl">
        <div className="flex items-center gap-3 px-5 py-4 border-b border-[var(--wo-glass-border)]">
          <Search className="w-5 h-5 text-[#FF4E00] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder={t('app.searchPlaceholder')}
            className="w-full bg-transparent text-sm text-[var(--wo-text-primary)] placeholder:text-[var(--wo-text-muted)] focus:outline-none"
          />
          <kbd className="px-2 py-0.5 rounded-lg bg-black/10 dark:bg-white/10 text-[10px] font-semibold text-[var(--wo-text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 flex flex-col gap-1">
          {results.length === 0 ? (
            <p className="py-10 text-center text-sm text-[var(--wo-text-muted)]">
              {t('app.commandPaletteEmpty')}
            </p>
          ) : (
            results.slice(0, 12).map((mod, idx) => {
              const Icon = mod.icon;
              const selected = idx === selectedIndex;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    navigate(mod.route);
                    onClose();
                  }}
                  className={cn(
                    'w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl text-left transition-colors cursor-pointer',
                    selected
                      ? 'bg-[#FF4E00] text-white'
                      : 'text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/8'
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{t(mod.labelKey)}</p>
                      <p
                        className={cn(
                          'text-[11px] truncate',
                          selected ? 'text-white/80' : 'text-[var(--wo-text-muted)]'
                        )}
                      >
                        {t(`groups.${mod.group}`)} · {mod.route}
                      </p>
                    </div>
                  </div>
                  {selected ? (
                    <CornerDownLeft className="w-4 h-4 shrink-0" />
                  ) : (
                    <ArrowRight className="w-4 h-4 opacity-40 shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
