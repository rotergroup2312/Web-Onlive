import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  Building2,
  Check,
  ChevronDown,
  Cloud,
  Globe,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sun,
  Menu,
} from 'lucide-react';
import { moduleRegistry } from '../../lib/module-registry/registry';
import { findModuleByPath } from '../../lib/module-registry/helpers';
import { setAppLanguage } from '../../lib/i18n';
import type { Role } from '../../lib/rbac/types';
import { useAuthStore } from '../../lib/store/useAuthStore';
import { logoutApi } from '../../modules/auth/services/authApi';
import {
  fetchNotifications,
  markAllNotificationsReadApi,
} from '../../modules/saas/services/saasApi';
import type { NotificationItemDto } from '../../modules/saas/types';
import { useTheme } from '../../lib/theme/useTheme';
import { useFirebase } from '../../lib/firebase/FirebaseProvider';
import { getInitials } from '../../lib/utils/format';
import { cn } from '../../lib/utils/cn';
import { Dropdown, toast } from '../../components/ui';
import { CreateOrganizationModal } from '../../components/shared/CreateOrganizationModal';
import { CreateWebsiteModal } from '../../components/shared/CreateWebsiteModal';

export interface TopbarProps {
  sidebarCollapsed: boolean;
  onOpenCommandPalette: () => void;
  onOpenMobileMenu: () => void;
}

const ROLES: Role[] = ['SuperAdmin', 'Admin', 'Manager', 'Employee', 'User'];

export function Topbar({
  sidebarCollapsed,
  onOpenCommandPalette,
  onOpenMobileMenu,
}: TopbarProps) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();

  const resolvedTheme = useTheme((s) => s.resolved);
  const toggleTheme = useTheme((s) => s.toggleTheme);

  const user = useAuthStore((s) => s.user);
  const organizations = useAuthStore((s) => s.organizations);
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());
  const setActiveTenant = useAuthStore((s) => s.setActiveTenant);
  const setRole = useAuthStore((s) => s.setRole);
  const logout = useAuthStore((s) => s.logout);
  const sessionToken = useAuthStore((s) => s.sessionToken);
  const {
    user: cloudUser,
    syncing: cloudSyncing,
    signInWithGoogle,
    signOutCloud,
    triggerSync,
  } = useFirebase();

  const [notifications, setNotifications] = useState<NotificationItemDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [orgModalOpen, setOrgModalOpen] = useState(false);
  const [siteModalOpen, setSiteModalOpen] = useState(false);
  const [siteModalOrgId, setSiteModalOrgId] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!sessionToken) return;
    let active = true;
    const load = () => {
      fetchNotifications(false)
        .then((res) => {
          if (!active) return;
          setNotifications(res.items.slice(0, 6));
          setUnreadCount(res.unreadCount);
        })
        .catch(() => {
          // Non-fatal in topbar
        });
    };
    load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [sessionToken]);

  const activeModule = useMemo(
    () => findModuleByPath(moduleRegistry, location.pathname),
    [location.pathname]
  );

  const currentLang =
    i18n.language === 'en' ? 'en' : i18n.language === 'tr' ? 'tr' : 'az';

  const handleToggleLang = () => {
    const next: 'az' | 'tr' | 'en' =
      currentLang === 'az' ? 'tr' : currentLang === 'tr' ? 'en' : 'az';
    setAppLanguage(next);
    toast(
      next === 'az'
        ? 'Dil Azərbaycan dilinə dəyişdirildi'
        : next === 'tr'
          ? 'Dil Türkçe olarak değiştirildi'
          : 'Language switched to English',
      'info'
    );
  };

  const markAllRead = () => {
    if (!sessionToken) return;
    markAllNotificationsReadApi()
      .then(() => {
        setNotifications((prev) =>
          prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() }))
        );
        setUnreadCount(0);
      })
      .catch(() => {
        // Non-fatal
      });
  };

  return (
    <header
      className={cn(
        'fixed top-0 right-0 left-0 h-14 md:h-[72px] z-30 glass-surface-strong border-b border-[var(--wo-glass-border)] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 transition-all duration-200',
        sidebarCollapsed ? 'md:left-[80px] md:pl-7' : 'md:left-[272px]'
      )}
    >
      {/* Left Zone: Mobile Menu + Tenant Selector + Breadcrumbs */}
      <div className="flex items-center gap-2 sm:gap-4 flex-1 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Menyunu aç"
          className="md:hidden w-11 h-11 rounded-2xl flex items-center justify-center text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Organization -> Website Multi-Tenant Switcher */}
        <Dropdown
          align="left"
          className="min-w-0 max-w-full"
          panelClassName="w-[290px] sm:w-[320px] p-3"
          trigger={
            <button
              type="button"
              aria-label={t('app.tenantSelector')}
              className="min-h-[44px] flex items-center gap-2.5 px-3 py-1.5 rounded-2xl glass-surface-subtle hover:border-[var(--wo-glass-border-strong)] transition-colors cursor-pointer w-full max-w-[180px] sm:max-w-[270px] overflow-hidden"
            >
              <Building2 className="w-4 h-4 text-[#FF4E00] shrink-0" />
              <div className="flex flex-col text-left min-w-0 flex-1">
                <span className="text-xs font-bold text-[var(--wo-text-primary)] truncate leading-tight">
                  {activeOrg.name}
                </span>
                <span className="text-[11px] text-[var(--wo-text-muted)] truncate leading-tight mt-0.5">
                  {activeWebsite.name}
                </span>
              </div>
              <ChevronDown className="w-4 h-4 text-[var(--wo-text-muted)] shrink-0" />
            </button>
          }
        >
          {(close) => (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between px-2">
                <p className="text-[11px] font-bold text-[var(--wo-text-muted)]">
                  {t('app.tenantSelector')}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    navigate('/erp/organizations');
                  }}
                  className="text-[11px] font-semibold text-[#FF4E00] hover:underline cursor-pointer"
                >
                  Hamısını idarə et
                </button>
              </div>
              <div className="flex flex-col gap-3 max-h-72 overflow-y-auto pr-0.5">
                {organizations.map((org) => (
                  <div key={org.id} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 px-2 py-1">
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-[var(--wo-text-primary)] block truncate">
                          {org.name}
                        </span>
                        <span className="text-[10px] text-[var(--wo-text-muted)] block truncate">
                          {org.industry}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] font-semibold text-[#FF4E00] uppercase">
                          {org.plan}
                        </span>
                        <button
                          type="button"
                          title={`"${org.name}" üçün yeni sayt`}
                          aria-label={`"${org.name}" üçün yeni sayt əlavə et`}
                          onClick={() => {
                            close();
                            setSiteModalOrgId(org.id);
                            setSiteModalOpen(true);
                          }}
                          className="w-6 h-6 rounded-lg flex items-center justify-center text-[var(--wo-text-muted)] hover:text-[#FF4E00] hover:bg-[#FF4E00]/10 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {org.websites.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          setSiteModalOrgId(org.id);
                          setSiteModalOpen(true);
                        }}
                        className="w-full px-3 py-2 rounded-xl text-[11px] text-[var(--wo-text-muted)] hover:text-[#FF4E00] hover:bg-black/5 dark:hover:bg-white/8 text-left cursor-pointer"
                      >
                        + İlk saytı əlavə et
                      </button>
                    ) : (
                      org.websites.map((site) => {
                        const isSelected =
                          org.id === activeOrg.id && site.id === activeWebsite.id;
                        return (
                          <button
                            key={site.id}
                            type="button"
                            onClick={() => {
                              setActiveTenant(org.id, site.id);
                              toast(`${org.name} · ${site.name} aktiv edildi`, 'info');
                              close();
                            }}
                            className={cn(
                              'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer text-left',
                              isSelected
                                ? 'bg-[#FF4E00]/15 text-[#FF4E00] font-semibold'
                                : 'text-[var(--wo-text-secondary)] hover:bg-black/5 dark:hover:bg-white/8'
                            )}
                          >
                            <span className="flex items-center gap-2 truncate">
                              <Globe className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{site.name}</span>
                            </span>
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--wo-glass-border)]">
                <button
                  type="button"
                  onClick={() => {
                    close();
                    setOrgModalOpen(true);
                  }}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-[#FF4E00] text-white text-xs font-semibold hover:bg-[#e03f00] transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Müəssisə</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    setSiteModalOrgId(activeOrg.id);
                    setSiteModalOpen(true);
                  }}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl glass-surface-subtle text-[var(--wo-text-primary)] text-xs font-semibold hover:border-[#FF4E00]/50 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#FF4E00]" />
                  <span>Yeni sayt</span>
                </button>
              </div>
            </div>
          )}
        </Dropdown>

        {/* Automatic Registry Breadcrumb (Desktop) */}
        {activeModule && (
          <nav
            aria-label="Naviqasiya yolu"
            className="hidden xl:flex items-center gap-2 text-xs text-[var(--wo-text-muted)] truncate"
          >
            <span>{t(`groups.${activeModule.group}`)}</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-[var(--wo-text-primary)] truncate">
              {t(activeModule.labelKey)}
            </span>
          </nav>
        )}
      </div>

      {/* Right Zone: Ctrl+K Search, Notifications, Theme, Language, Profile */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        {/* Command Palette Trigger */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Sürətli axtarış (Ctrl+K)"
          className="hidden sm:flex min-h-[44px] items-center gap-2.5 px-3 lg:px-4 rounded-2xl glass-surface-subtle hover:border-[var(--wo-glass-border-strong)] text-xs text-[var(--wo-text-muted)] transition-colors cursor-pointer"
        >
          <Search className="w-4 h-4 text-[var(--wo-text-secondary)]" />
          <span className="hidden lg:inline whitespace-nowrap">Sürətli axtarış...</span>
          <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded-md bg-black/5 dark:bg-white/10 text-[10px] font-semibold text-[var(--wo-text-secondary)]">
            Ctrl+K
          </kbd>
        </button>

        {/* Notifications */}
        <Dropdown
          panelClassName="w-[310px] p-3"
          trigger={
            <button
              type="button"
              aria-label={t('app.notifications')}
              className="relative min-w-[44px] min-h-[44px] rounded-2xl flex items-center justify-center text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Bell className="w-[19px] h-[19px]" />
              {unreadCount > 0 && (
                <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#FF4E00] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
          }
        >
          {(close) => (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold text-[var(--wo-text-primary)]">
                  {t('app.notifications')}
                </span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="text-[11px] font-semibold text-[#FF4E00] hover:underline cursor-pointer"
                  >
                    {t('app.markAllRead')}
                  </button>
                )}
              </div>
              <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="p-3 text-center text-xs text-[var(--wo-text-muted)]">
                    Bildiriş yoxdur.
                  </p>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      className={cn(
                        'p-2.5 rounded-xl text-xs transition-colors',
                        n.readAt
                          ? 'text-[var(--wo-text-muted)]'
                          : 'bg-[#FF4E00]/8 text-[var(--wo-text-primary)] font-medium'
                      )}
                    >
                      <p className="leading-snug">{n.title}</p>
                      <span className="text-[10px] text-[var(--wo-text-muted)] mt-1 block tabular-nums">
                        {new Date(n.createdAt).toLocaleString('az-AZ')}
                      </span>
                    </div>
                  ))
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  close();
                  navigate('/notifications');
                }}
                className="w-full pt-2 border-t border-[var(--wo-glass-border)] text-center text-xs font-semibold text-[#FF4E00] hover:underline cursor-pointer"
              >
                Bütün bildirişlərə bax
              </button>
            </div>
          )}
        </Dropdown>

        {/* Theme Switcher */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={resolvedTheme === 'dark' ? t('app.themeLight') : t('app.themeDark')}
          className="hidden sm:flex min-w-[44px] min-h-[44px] rounded-2xl items-center justify-center text-[var(--wo-text-secondary)] hover:text-[#FF4E00] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="w-[19px] h-[19px]" />
          ) : (
            <Moon className="w-[19px] h-[19px]" />
          )}
        </button>

        {/* Language Switcher */}
        <button
          type="button"
          onClick={handleToggleLang}
          aria-label={t('app.language')}
          className="hidden sm:flex min-h-[44px] px-3 rounded-2xl items-center gap-1.5 text-xs font-bold text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          <Globe className="w-4 h-4" />
          <span>{currentLang.toUpperCase()}</span>
        </button>

        {/* Profile & RBAC Role Switcher */}
        <Dropdown
          panelClassName="w-[260px] p-2.5"
          trigger={
            <button
              type="button"
              aria-label={t('app.profile')}
              className="min-h-[44px] flex items-center gap-2.5 pl-1.5 pr-2.5 py-1 rounded-2xl hover:bg-black/5 dark:hover:bg-white/8 transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-[#FF4E00] to-[#ff8c42] text-white font-bold text-xs flex items-center justify-center shrink-0">
                {getInitials(user.fullName)}
              </div>
              <div className="hidden sm:flex flex-col text-left">
                <span className="text-xs font-bold text-[var(--wo-text-primary)] leading-tight whitespace-nowrap">
                  {user.fullName}
                </span>
                <span className="text-[11px] text-[#FF4E00] font-semibold leading-tight">
                  {user.role}
                </span>
              </div>
            </button>
          }
        >
          {(close) => (
            <div className="flex flex-col gap-2">
              <div className="px-2.5 py-2 border-b border-[var(--wo-glass-border)]">
                <p className="text-xs font-bold text-[var(--wo-text-primary)]">{user.fullName}</p>
                <p className="text-[11px] text-[var(--wo-text-muted)] truncate">{user.email}</p>
              </div>
              <div className="sm:hidden flex flex-col gap-1 pb-2 border-b border-[var(--wo-glass-border)]">
                <button
                  type="button"
                  onClick={() => {
                    close();
                    onOpenCommandPalette();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs text-[var(--wo-text-secondary)] hover:bg-black/5 dark:hover:bg-white/8 cursor-pointer"
                >
                  <Search className="w-4 h-4 text-[#FF4E00]" />
                  <span>Sürətli axtarış</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toggleTheme();
                    close();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs text-[var(--wo-text-secondary)] hover:bg-black/5 dark:hover:bg-white/8 cursor-pointer"
                >
                  {resolvedTheme === 'dark' ? (
                    <Sun className="w-4 h-4 text-[#FF4E00]" />
                  ) : (
                    <Moon className="w-4 h-4 text-[#FF4E00]" />
                  )}
                  <span>{resolvedTheme === 'dark' ? t('app.themeLight') : t('app.themeDark')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleToggleLang();
                    close();
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs text-[var(--wo-text-secondary)] hover:bg-black/5 dark:hover:bg-white/8 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Globe className="w-4 h-4 text-[#FF4E00]" />
                    <span>{t('app.language')}</span>
                  </span>
                  <span className="font-bold text-[#FF4E00]">{currentLang.toUpperCase()}</span>
                </button>
              </div>
              <div className="px-2 py-1">
                <p className="text-[10px] font-bold text-[var(--wo-text-muted)] flex items-center gap-1.5 mb-1.5">
                  <Shield className="w-3 h-3 text-[#FF4E00]" />
                  {t('app.switchRole')}
                </p>
                <div className="flex flex-col gap-0.5">
                  {ROLES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setRole(r);
                        toast(`Aktiv rol: ${r}`, 'info');
                        close();
                      }}
                      className={cn(
                        'w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs transition-colors cursor-pointer',
                        user.role === r
                          ? 'bg-[#FF4E00]/15 text-[#FF4E00] font-bold'
                          : 'text-[var(--wo-text-secondary)] hover:bg-black/5 dark:hover:bg-white/8'
                      )}
                    >
                      <span>{r}</span>
                      {user.role === r && <Check className="w-3.5 h-3.5" />}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={cloudSyncing}
                onClick={async () => {
                  close();
                  try {
                    if (!cloudUser) {
                      await signInWithGoogle();
                      toast('Bulud sinxronizasiyası aktivləşdirildi', 'success');
                    } else {
                      await triggerSync();
                      toast('Məlumatlar buludla sinxronlaşdırıldı', 'success');
                    }
                  } catch {
                    toast('Google girişi tamamlanmadı', 'error');
                  }
                }}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/8 transition-colors cursor-pointer border-t border-[var(--wo-glass-border)] mt-1 disabled:opacity-60"
              >
                <span className="flex items-center gap-2 truncate">
                  {cloudSyncing ? (
                    <RefreshCw className="w-4 h-4 text-[#FF4E00] animate-spin shrink-0" />
                  ) : (
                    <Cloud className="w-4 h-4 text-[#FF4E00] shrink-0" />
                  )}
                  <span className="truncate">
                    {cloudUser ? 'Bulud sinxronizasiyası' : 'Google ilə buluda bağla'}
                  </span>
                </span>
                {cloudUser && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  navigate('/settings/security');
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/8 transition-colors cursor-pointer"
              >
                <Shield className="w-4 h-4 text-[#FF4E00]" />
                <span>Təhlükəsizlik və 2FA</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  close();
                  await Promise.allSettled([
                    logoutApi(sessionToken),
                    cloudUser ? signOutCloud() : Promise.resolve(),
                  ]);
                  logout();
                  navigate('/login', { replace: true });
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{t('app.logout')}</span>
              </button>
            </div>
          )}
        </Dropdown>
      </div>
      <CreateOrganizationModal
        open={orgModalOpen}
        onClose={() => setOrgModalOpen(false)}
      />
      <CreateWebsiteModal
        open={siteModalOpen}
        onClose={() => setSiteModalOpen(false)}
        defaultOrganizationId={siteModalOrgId}
      />
    </header>
  );
}
