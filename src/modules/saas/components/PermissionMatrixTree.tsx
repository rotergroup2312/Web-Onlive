import { useMemo } from 'react';
import { Checkbox, Input } from '../../../components/ui';
import type { PermissionCatalogItem } from '../types';

interface PermissionMatrixTreeProps {
  items: PermissionCatalogItem[];
  selectedIds: Set<string>;
  onToggleId: (id: string) => void;
  onToggleMany: (ids: string[], checked: boolean) => void;
  mode?: 'allow' | 'deny';
  reasons?: Record<string, string>;
  onReasonChange?: (id: string, reason: string) => void;
  disabled?: boolean;
  emptyText?: string;
}

interface GroupedScreen {
  screenKey: string;
  screenLabel: string;
  actions: PermissionCatalogItem[];
}

interface GroupedModule {
  moduleKey: string;
  moduleLabel: string;
  screens: GroupedScreen[];
  allIds: string[];
}

export function PermissionMatrixTree({
  items,
  selectedIds,
  onToggleId,
  onToggleMany,
  mode = 'allow',
  reasons,
  onReasonChange,
  disabled = false,
  emptyText = 'Göstərmək üçün aktiv icazə tapılmadı.',
}: PermissionMatrixTreeProps) {
  const groups = useMemo<GroupedModule[]>(() => {
    const modMap = new Map<
      string,
      {
        moduleKey: string;
        moduleLabel: string;
        screenMap: Map<string, GroupedScreen>;
        allIds: string[];
      }
    >();

    for (const item of items) {
      if (item.isActive === false) continue;
      let mod = modMap.get(item.moduleKey);
      if (!mod) {
        mod = {
          moduleKey: item.moduleKey,
          moduleLabel: item.moduleLabel,
          screenMap: new Map(),
          allIds: [],
        };
        modMap.set(item.moduleKey, mod);
      }
      let scr = mod.screenMap.get(item.screenKey);
      if (!scr) {
        scr = {
          screenKey: item.screenKey,
          screenLabel: item.screenLabel,
          actions: [],
        };
        mod.screenMap.set(item.screenKey, scr);
      }
      scr.actions.push(item);
      mod.allIds.push(item.id);
    }

    return Array.from(modMap.values()).map((m) => ({
      moduleKey: m.moduleKey,
      moduleLabel: m.moduleLabel,
      screens: Array.from(m.screenMap.values()),
      allIds: m.allIds,
    }));
  }, [items]);

  if (groups.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-[var(--wo-text-muted)]">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {groups.map((mod) => {
        const selectedInMod = mod.allIds.filter((id) => selectedIds.has(id)).length;
        const allModSelected = selectedInMod === mod.allIds.length && mod.allIds.length > 0;

        return (
          <div
            key={mod.moduleKey}
            className="rounded-2xl border border-[var(--wo-glass-border)] overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-black/[0.03] dark:bg-white/[0.03] border-b border-[var(--wo-glass-border)]">
              <Checkbox
                checked={allModSelected}
                disabled={disabled}
                onChange={(e) => onToggleMany(mod.allIds, e.target.checked)}
                label={mod.moduleLabel}
              />
              <span className="text-xs text-[var(--wo-text-muted)] tabular-nums whitespace-nowrap">
                {selectedInMod} / {mod.allIds.length}
                {mode === 'deny' ? ' məhdudlaşdırılıb' : ' seçilib'}
              </span>
            </div>

            <div className="divide-y divide-[var(--wo-glass-border)]">
              {mod.screens.map((scr) => {
                const screenIds = scr.actions.map((a) => a.id);
                const allScreenSelected =
                  screenIds.every((id) => selectedIds.has(id)) && screenIds.length > 0;

                return (
                  <div key={scr.screenKey} className="px-4 py-3 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--wo-text-primary)]">
                        {scr.screenLabel}
                      </span>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onToggleMany(screenIds, !allScreenSelected)}
                        className="text-xs font-medium text-[#FF4E00] hover:underline disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {allScreenSelected ? 'Seçimi təmizlə' : 'Hamısını seç'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {scr.actions.map((action) => {
                        const checked = selectedIds.has(action.id);
                        return (
                          <div key={action.id} className="flex flex-col gap-1.5">
                            <div
                              className={`flex items-start justify-between gap-2 px-3 py-2 rounded-xl border transition-colors ${
                                checked
                                  ? mode === 'deny'
                                    ? 'border-red-500/40 bg-red-500/8'
                                    : 'border-[#FF4E00]/40 bg-[#FF4E00]/8'
                                  : 'border-[var(--wo-glass-border)] hover:border-[var(--wo-glass-border-strong)]'
                              }`}
                            >
                              <Checkbox
                                checked={checked}
                                disabled={disabled}
                                onChange={() => onToggleId(action.id)}
                                label={
                                  action.isCustom
                                    ? `${action.actionLabel} · xüsusi`
                                    : action.actionLabel
                                }
                              />
                            </div>
                            {mode === 'deny' && checked && onReasonChange && (
                              <Input
                                placeholder="Məhdudiyyət səbəbi..."
                                value={reasons?.[action.id] ?? ''}
                                disabled={disabled}
                                onChange={(e) => onReasonChange(action.id, e.target.value)}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
