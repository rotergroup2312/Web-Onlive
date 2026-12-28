import { useMemo, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  BarChart3,
  BellRing,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crown,
  FileClock,
  GitBranch,
  Inbox,
  Infinity as InfinityIcon,
  KeyRound,
  Layers,
  ListChecks,
  Lock,
  Radio,
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import { moduleRegistry } from '../../lib/module-registry/registry';
import {
  filterAccessibleModules,
  groupModulesByCategory,
} from '../../lib/module-registry/helpers';
import { isPlanSufficient } from '../../lib/rbac/permissions';
import { useAuthStore } from '../../lib/store/useAuthStore';
import { cn } from '../../lib/utils/cn';
import { Tooltip } from '../../components/ui';

export interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function Sidebar({ collapsed, onToggleCollapse }: SidebarProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const featureFlags = useAuthStore((s) => s.featureFlags);
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());
  const effectiveCategoryId = activeWebsite?.categoryId || activeOrg.categoryId;
  const effectiveSubCategoryId =
    activeWebsite?.subCategoryId || activeOrg.subCategoryId;

  const effectivePermissions = useAuthStore((s) => s.effectivePermissions);
  const subscription = useAuthStore((s) => s.subscription);

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const saasLinks = useMemo(() => {
    if (user.role === 'SuperAdmin') {
      return {
        groupId: 'saas-superadmin',
        label: 'Platforma İdarəetməsi',
        items: [
          { to: '/superadmin/plans', label: 'Planlar', icon: Layers },
          { to: '/superadmin/tenants', label: 'Adminlər', icon: Users },
          { to: '/superadmin/permissions', label: 'İcazə kataloqu', icon: KeyRound },
          { to: '/superadmin/audit-logs', label: 'Qlobal audit', icon: FileClock },
          { to: '/superadmin/settings', label: 'Sistem ayarları', icon: Settings },
        ],
      };
    }
    const items: Array<{ to: string; label: string; icon: typeof Crown }> = [];
    const has = (code: string) =>
      user.role === 'Admin' ||
      effectivePermissions.includes('*') ||
      effectivePermissions.includes(code);
    if (has('admin:subscription:view')) {
      items.push({ to: '/admin/subscription', label: 'Abunəlik', icon: Crown });
    }
    if (has('admin:roles:view')) {
      items.push({ to: '/admin/roles', label: 'Vəzifələr', icon: Shield });
    }
    if (has('admin:users:view')) {
      items.push({ to: '/admin/users', label: 'İstifadəçilər', icon: Users });
    }
    if (has('admin:audit_logs:view')) {
      items.push({ to: '/admin/audit-logs', label: 'Audit jurnalı', icon: FileClock });
    }
    if (items.length === 0) return null;
    return {
      groupId: 'saas-tenant',
      label: 'Təşkilat İdarəetməsi',
      items,
    };
  }, [user.role, effectivePermissions]);

  const crmLinks = useMemo(() => {
    const has = (code: string) =>
      user.role === 'SuperAdmin' ||
      user.role === 'Admin' ||
      effectivePermissions.includes('*') ||
      effectivePermissions.includes(code);
    const items: Array<{ to: string; label: string; icon: typeof Inbox }> = [];
    if (has('crm:leads:view')) items.push({ to: '/crm/leads', label: 'Müraciətlər', icon: Inbox });
    if (has('crm:tasks:view')) items.push({ to: '/crm/tasks', label: 'Tapşırıqlar / SLA', icon: ListChecks });
    if (has('crm:customers:view')) items.push({ to: '/crm/customers', label: 'Müştəri kartları', icon: Users });
    if (has('crm:channels:view')) items.push({ to: '/crm/channels', label: 'Kanallar', icon: Radio });
    if (has('crm:journeys:view')) items.push({ to: '/crm/journeys', label: 'Müştəri yolları', icon: GitBranch });
    if (has('crm:schedules:view')) items.push({ to: '/crm/schedules', label: 'İş saatları', icon: CalendarClock });
    if (has('crm:templates:view')) items.push({ to: '/crm/templates', label: 'Şablonlar', icon: BellRing });
    if (has('crm:queue:view')) items.push({ to: '/crm/queue', label: 'İnteqrasiya növbəsi', icon: Activity });
    if (has('crm:reports:view')) items.push({ to: '/crm/reports', label: 'CRM hesabatları', icon: BarChart3 });
    if (items.length === 0) return null;
    return {
      groupId: 'crm-journey',
      label: 'Müraciət və Müştəri Yolu',
      items,
    };
  }, [user.role, effectivePermissions]);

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

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  return (
    <aside
      aria-label="Əsas naviqasiya"
      className={cn(
        'hidden md:flex flex-col fixed left-0 top-0 h-screen z-40 glass-surface-strong border-r border-[var(--wo-glass-border)] transition-all duration-200',
        collapsed ? 'w-[80px]' : 'w-[272px]'
      )}
    >
      {/* Brand Header */}
      <div
        className={cn(
          'relative h-[72px] flex items-center border-b border-[var(--wo-glass-border)] shrink-0',
          collapsed ? 'justify-center px-2' : 'justify-between gap-3 px-4'
        )}
      >
        <NavLink
          to="/"
          aria-label="Web Onlive — Ana Səhifə"
          className={cn(
            'flex items-center gap-3 min-w-0 focus-visible:outline-none',
            collapsed && 'justify-center'
          )}
        >
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-[#FF4E00] to-[#ff8c42] flex items-center justify-center text-white shadow-[0_6px_18px_rgba(255,78,0,0.38)] shrink-0">
            <InfinityIcon className="w-5 h-5" />
          </div>
          {!collapsed && (
            <span className="text-base font-bold tracking-tight text-[var(--wo-text-primary)] whitespace-nowrap truncate">
              Web Onlive
            </span>
          )}
        </NavLink>

        {!collapsed ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={t('app.collapseSidebar')}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={t('app.expandSidebar')}
            className="absolute -right-3.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full glass-surface-strong border border-[var(--wo-glass-border-strong)] shadow-md flex items-center justify-center text-[var(--wo-text-secondary)] hover:text-[#FF4E00] hover:border-[#FF4E00]/50 transition-colors cursor-pointer z-50"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Registry-Generated Grouped Nav */}
      <nav
        className={cn(
          'flex-1 overflow-y-auto overflow-x-hidden flex flex-col',
          collapsed ? 'px-2 py-3.5 gap-2.5 items-center' : 'px-3.5 py-4 gap-4'
        )}
      >
        {saasLinks && (
          <div
            className={cn(
              'flex flex-col w-full',
              collapsed ? 'items-center gap-1.5' : 'gap-1'
            )}
          >
            {!collapsed && (
              <button
                type="button"
                onClick={() => toggleGroup(saasLinks.groupId)}
                className="px-3 py-1.5 flex items-center justify-between text-[11px] font-bold text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] transition-colors cursor-pointer rounded-xl"
              >
                <span>{saasLinks.label}</span>
                <ChevronDown
                  className={cn(
                    'w-3.5 h-3.5 transition-transform shrink-0',
                    collapsedGroups[saasLinks.groupId] && '-rotate-90'
                  )}
                />
              </button>
            )}
            {(!collapsedGroups[saasLinks.groupId] || collapsed) &&
              saasLinks.items.map((item) => {
                const Icon = item.icon;
                const isActive =
                  location.pathname === item.to ||
                  location.pathname.startsWith(`${item.to}/`);
                const el = (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    aria-label={collapsed ? item.label : undefined}
                    className={cn(
                      'flex items-center rounded-2xl text-[13px] font-medium transition-all duration-150 shrink-0',
                      collapsed
                        ? 'w-11 h-11 justify-center p-0'
                        : 'w-full min-h-[42px] gap-3 px-3.5 py-2.5',
                      isActive
                        ? 'bg-[#FF4E00] text-white font-semibold shadow-[0_6px_16px_rgba(255,78,0,0.34)]'
                        : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/[0.07]'
                    )}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    {!collapsed && <span className="truncate flex-1">{item.label}</span>}
                  </NavLink>
                );
                return collapsed ? (
                  <Tooltip
                    key={item.to}
                    content={item.label}
                    side="right"
                    className="w-full flex justify-center"
                  >
                    {el}
                  </Tooltip>
                ) : (
                  el
                );
              })}
            {!collapsed && <div className="h-px bg-[var(--wo-glass-border)] mt-2" />}
          </div>
        )}
        {crmLinks && (
          <div
            className={cn(
              'flex flex-col w-full',
              collapsed ? 'items-center gap-1.5' : 'gap-1'
            )}
          >
            {!collapsed && (
              <button
                type="button"
                onClick={() => toggleGroup(crmLinks.groupId)}
                className="px-3 py-1.5 flex items-center justify-between text-[11px] font-bold text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] transition-colors cursor-pointer rounded-xl"
              >
                <span>{crmLinks.label}</span>
                <ChevronDown
                  className={cn(
                    'w-3.5 h-3.5 transition-transform shrink-0',
                    collapsedGroups[crmLinks.groupId] && '-rotate-90'
                  )}
                />
              </button>
            )}
            {(!collapsedGroups[crmLinks.groupId] || collapsed) &&
              crmLinks.items.map((item) => {
                const Icon = item.icon;
                const isActive =
                  location.pathname === item.to ||
                  location.pathname.startsWith(`${item.to}/`);
                const el = (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    aria-label={collapsed ? item.label : undefined}
                    className={cn(
                      'flex items-center rounded-2xl text-[13px] font-medium transition-all duration-150 shrink-0',
                      collapsed
                        ? 'w-11 h-11 justify-center p-0'
                        : 'w-full min-h-[42px] gap-3 px-3.5 py-2.5',
                      isActive
                        ? 'bg-[#FF4E00] text-white font-semibold shadow-[0_6px_16px_rgba(255,78,0,0.34)]'
                        : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/[0.07]'
                    )}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    {!collapsed && <span className="truncate flex-1">{item.label}</span>}
                  </NavLink>
                );
                return collapsed ? (
                  <Tooltip
                    key={item.to}
                    content={item.label}
                    side="right"
                    className="w-full flex justify-center"
                  >
                    {el}
                  </Tooltip>
                ) : (
                  el
                );
              })}
            {!collapsed && <div className="h-px bg-[var(--wo-glass-border)] mt-2" />}
          </div>
        )}
        {groupedModules.map((group, groupIdx) => {
          const isGroupClosed = Boolean(collapsedGroups[group.groupId]) && !collapsed;
          return (
            <div
              key={group.groupId}
              className={cn(
                'flex flex-col w-full',
                collapsed ? 'items-center gap-1.5' : 'gap-1'
              )}
            >
              {!collapsed ? (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.groupId)}
                  className="px-3 py-1.5 flex items-center justify-between text-[11px] font-bold text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] transition-colors cursor-pointer rounded-xl"
                >
                  <span>{t(group.labelKey)}</span>
                  <ChevronDown
                    className={cn(
                      'w-3.5 h-3.5 transition-transform shrink-0',
                      isGroupClosed && '-rotate-90'
                    )}
                  />
                </button>
              ) : (
                groupIdx > 0 && (
                  <div className="h-px w-8 bg-[var(--wo-glass-border)] my-1 shrink-0" />
                )
              )}

              {!isGroupClosed &&
                group.modules.map((mod) => {
                  const Icon = mod.icon;
                  const locked = !isPlanSufficient(activeOrg.plan, mod.planRequired);
                  const isActive =
                    mod.route === '/'
                      ? location.pathname === '/'
                      : location.pathname === mod.route ||
                        location.pathname.startsWith(`${mod.route}/`);

                  const linkEl = (
                    <NavLink
                      key={mod.id}
                      to={mod.route}
                      aria-label={collapsed ? t(mod.labelKey) : undefined}
                      className={cn(
                        'flex items-center rounded-2xl text-[13px] font-medium transition-all duration-150 shrink-0',
                        collapsed
                          ? 'w-11 h-11 justify-center p-0'
                          : 'w-full min-h-[42px] gap-3 px-3.5 py-2.5',
                        isActive
                          ? 'bg-[#FF4E00] text-white font-semibold shadow-[0_6px_16px_rgba(255,78,0,0.34)]'
                          : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/[0.07]'
                      )}
                    >
                      <Icon className="w-[18px] h-[18px] shrink-0" />
                      {!collapsed && (
                        <>
                          <span className="truncate flex-1">{t(mod.labelKey)}</span>
                          {locked && (
                            <Lock
                              className={cn(
                                'w-3.5 h-3.5 shrink-0',
                                isActive ? 'text-white/80' : 'text-[var(--wo-text-muted)]'
                              )}
                              aria-label="Tarif yüksəldilməsi tələb olunur"
                            />
                          )}
                        </>
                      )}
                    </NavLink>
                  );

                  return collapsed ? (
                    <Tooltip
                      key={mod.id}
                      content={t(mod.labelKey)}
                      side="right"
                      className="w-full flex justify-center"
                    >
                      {linkEl}
                    </Tooltip>
                  ) : (
                    linkEl
                  );
                })}
            </div>
          );
        })}
      </nav>

      {/* Active Subscription Plan Card */}
      <div
        className={cn(
          'border-t border-[var(--wo-glass-border)] shrink-0',
          collapsed ? 'p-3 flex justify-center' : 'p-3.5'
        )}
      >
        {collapsed ? (
          <Tooltip
            content={subscription?.planName ?? `${activeOrg.plan.toUpperCase()} Plan`}
            side="right"
          >
            <NavLink
              to={user.role === 'SuperAdmin' ? '/superadmin/plans' : '/admin/subscription'}
              aria-label={subscription?.planName ?? `${activeOrg.plan.toUpperCase()} Plan`}
              className="w-11 h-11 rounded-2xl glass-surface-subtle hover:border-[var(--wo-glass-border-strong)] flex items-center justify-center transition-colors"
            >
              <Crown className="w-[18px] h-[18px] text-[#FF4E00]" />
            </NavLink>
          </Tooltip>
        ) : (
          <NavLink
            to={user.role === 'SuperAdmin' ? '/superadmin/plans' : '/admin/subscription'}
            className="flex items-center gap-3 px-3 py-2.5 rounded-2xl glass-surface-subtle hover:border-[var(--wo-glass-border-strong)] transition-colors"
          >
            <div className="w-9 h-9 rounded-xl bg-[#FF4E00]/15 text-[#FF4E00] flex items-center justify-center shrink-0">
              <Crown className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[var(--wo-text-primary)] truncate">
                {subscription?.planName ?? `${activeOrg.plan.toUpperCase()} Plan`}
              </p>
              <p className="text-[11px] text-[var(--wo-text-muted)] truncate">
                {activeOrg.name}
              </p>
            </div>
          </NavLink>
        )}
      </div>
    </aside>
  );
}

