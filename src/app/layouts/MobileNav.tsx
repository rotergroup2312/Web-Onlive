import { useMemo } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard,
  Users,
  ShoppingBag,
  Layers,
  Grid2x2,
  Lock,
} from 'lucide-react';
import { moduleRegistry } from '../../lib/module-registry/registry';
import {
  filterAccessibleModules,
  groupModulesByCategory,
} from '../../lib/module-registry/helpers';
import { isPlanSufficient } from '../../lib/rbac/permissions';
import { useAuthStore } from '../../lib/store/useAuthStore';
import { cn } from '../../lib/utils/cn';
import { Drawer } from '../../components/ui';

export interface MobileNavProps {
  drawerOpen: boolean;
  onOpenDrawer: () => void;
  onCloseDrawer: () => void;
}

const BOTTOM_TABS = [
  { id: 'dashboard', label: 'Ana Səhifə', route: '/', icon: LayoutDashboard },
  { id: 'customers', label: 'Müştərilər', route: '/erp/customers', icon: Users },
  { id: 'orders', label: 'Sifarişlər', route: '/sales/orders', icon: ShoppingBag },
  { id: 'page-editor', label: 'Sayt', route: '/site/page-editor', icon: Layers },
];

export function MobileNav({ drawerOpen, onOpenDrawer, onCloseDrawer }: MobileNavProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const featureFlags = useAuthStore((s) => s.featureFlags);
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());
  const effectiveCategoryId = activeWebsite?.categoryId || activeOrg.categoryId;
  const effectiveSubCategoryId =
    activeWebsite?.subCategoryId || activeOrg.subCategoryId;

  const groupedModules = useMemo(() => {
    const accessible = filterAccessibleModules(
      moduleRegistry,
      user.role,
      user.customPermissions,
      featureFlags,
      {
        categoryId: effectiveCategoryId,
        subCategoryId: effectiveSubCategoryId,
      }
    );
    return groupModulesByCategory(accessible);
  }, [
    user.role,
    user.customPermissions,
    featureFlags,
    effectiveCategoryId,
    effectiveSubCategoryId,
  ]);

  return (
    <>
      <nav
        aria-label="Mobil alt naviqasiya"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 glass-surface-strong border-t border-[var(--wo-glass-border)] pb-safe"
      >
        <div className="grid grid-cols-5 gap-1 px-2 py-1.5">
          {BOTTOM_TABS.map((tab) => {
            const Icon = tab.icon;
            const active =
              tab.route === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(tab.route);
            return (
              <NavLink
                key={tab.id}
                to={tab.route}
                className={cn(
                  'min-h-[48px] px-1 py-1.5 rounded-2xl flex flex-col items-center justify-center gap-1 text-[10px] font-semibold leading-none transition-colors',
                  active
                    ? 'bg-[#FF4E00]/12 text-[#FF4E00]'
                    : 'text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)]'
                )}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate max-w-[64px]">{tab.label}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={onOpenDrawer}
            className="min-h-[48px] px-1 py-1.5 rounded-2xl flex flex-col items-center justify-center gap-1 text-[10px] font-semibold leading-none text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] cursor-pointer transition-colors"
          >
            <Grid2x2 className="w-[18px] h-[18px] shrink-0" />
            <span className="truncate max-w-[64px]">{t('app.allMenu')}</span>
          </button>
        </div>
      </nav>

      <Drawer
        open={drawerOpen}
        onClose={onCloseDrawer}
        side="left"
        size="sm"
        title="Web Onlive"
        subtitle={`${activeOrg.name} · ${activeOrg.plan.toUpperCase()}`}
      >
        <nav className="flex flex-col gap-5 pb-6">
          {groupedModules.map((group) => (
            <div key={group.groupId} className="flex flex-col gap-1">
              <span className="px-3 py-1 text-[11px] font-bold text-[var(--wo-text-muted)]">
                {t(group.labelKey)}
              </span>
              {group.modules.map((mod) => {
                const Icon = mod.icon;
                const locked = !isPlanSufficient(activeOrg.plan, mod.planRequired);
                const active =
                  mod.route === '/'
                    ? location.pathname === '/'
                    : location.pathname.startsWith(mod.route);
                return (
                  <NavLink
                    key={mod.id}
                    to={mod.route}
                    onClick={onCloseDrawer}
                    className={cn(
                      'min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition-colors',
                      active
                        ? 'bg-[#FF4E00] text-white font-semibold'
                        : 'text-[var(--wo-text-secondary)] hover:bg-black/5 dark:hover:bg-white/10'
                    )}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate flex-1">{t(mod.labelKey)}</span>
                    {locked && <Lock className="w-3.5 h-3.5 opacity-70 shrink-0" />}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
      </Drawer>
    </>
  );
}
