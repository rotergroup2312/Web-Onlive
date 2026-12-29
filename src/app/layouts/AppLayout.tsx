import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { cn } from '../../lib/utils/cn';
import { useAuthStore } from '../../lib/store/useAuthStore';
import { AuthApiError, fetchAuthMeApi } from '../../modules/auth/services/authApi';
import { fetchTenantOrganizations } from '../../modules/saas/services/saasApi';
import { SubscriptionBanner } from '../../modules/saas/components/SubscriptionBanner';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { MobileNav } from './MobileNav';
import { CommandPalette } from './CommandPalette';

export function AppLayout() {
  const sessionToken = useAuthStore((s) => s.sessionToken);
  const syncAuthUser = useAuthStore((s) => s.syncAuthUser);
  const setSaasContext = useAuthStore((s) => s.setSaasContext);
  const setOrganizations = useAuthStore((s) => s.setOrganizations);
  const logout = useAuthStore((s) => s.logout);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth >= 768 && window.innerWidth < 1200;
    }
    return false;
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      }
    };
    const handleResize = () => {
      const w = window.innerWidth;
      if (w >= 768 && w < 1200) {
        setSidebarCollapsed(true);
      } else if (w >= 1200) {
        setSidebarCollapsed(false);
      }
      if (w >= 768) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const sync = () => {
      const requestedToken = useAuthStore.getState().sessionToken;
      fetchAuthMeApi(requestedToken)
        .then((me) => {
          if (!active) return;
          if (me.user?.id) {
            syncAuthUser({
              token: me.token ?? requestedToken,
              user: me.user,
              databaseDriver: me.databaseDriver,
            });
          }
          setSaasContext({
            tenantId: me.tenantId ?? null,
            tenantName: me.tenantName ?? null,
            tenantRoleName: me.tenantRoleName ?? null,
            permissionsVersion: me.permissionsVersion,
            twoFactorEnabled: me.twoFactorEnabled,
            effectivePermissions: me.effectivePermissions ?? [],
            deniedOverrideCodes: me.deniedOverrideCodes ?? [],
            subscription: me.subscription ?? null,
          });
        })
        .catch((err) => {
          if (!active) return;
          if (requestedToken !== useAuthStore.getState().sessionToken) return;
          if (err instanceof AuthApiError && err.status === 401) {
            logout();
          }
        });
      fetchTenantOrganizations()
        .then((res) => {
          if (!active) return;
          setOrganizations(
            res.items.map((o) => ({
              id: o.id,
              name: o.name,
              industry: o.industry,
              categoryId: o.categoryId,
              subCategoryId: o.subCategoryId,
              plan: (o.plan === 'starter' || o.plan === 'growth' || o.plan === 'pro' || o.plan === 'enterprise'
                ? o.plan
                : 'starter'),
              city: o.city,
              description: o.description,
              createdAt: o.createdAt,
              websites: o.websites,
            }))
          );
        })
        .catch(() => {
          // Non-fatal background sync
        });
    };
    sync();
    const interval = window.setInterval(sync, 45_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [sessionToken, syncAuthUser, setSaasContext, setOrganizations, logout]);

  return (
    <div className="min-h-screen relative bg-[var(--wo-canvas)] text-[var(--wo-text-primary)] overflow-x-clip">
      {/* Ambient #FF4E00 Gradient Mesh Orbs for Glassmorphism Depth */}
      <div
        aria-hidden="true"
        className="fixed -top-28 -left-24 w-[480px] h-[480px] rounded-full blur-[120px] pointer-events-none z-0"
        style={{ background: 'var(--wo-orb-primary)' }}
      />
      <div
        aria-hidden="true"
        className="fixed bottom-[-140px] right-[4%] w-[560px] h-[560px] rounded-full blur-[140px] pointer-events-none z-0"
        style={{ background: 'var(--wo-orb-secondary)' }}
      />
      <div
        aria-hidden="true"
        className="fixed top-[38%] left-[44%] w-[360px] h-[360px] rounded-full blur-[140px] pointer-events-none z-0"
        style={{ background: 'var(--wo-orb-tertiary)' }}
      />

      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />

      <Topbar
        sidebarCollapsed={sidebarCollapsed}
        onOpenCommandPalette={() => setCommandOpen(true)}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
      />

      <main
        className={cn(
          'relative z-10 pt-14 md:pt-[72px] pb-24 md:pb-10 min-h-screen transition-all duration-200',
          sidebarCollapsed ? 'md:pl-[80px]' : 'md:pl-[272px]'
        )}
      >
        <div className="w-full max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7">
          <SubscriptionBanner />
          <Outlet />
        </div>
      </main>

      <MobileNav
        drawerOpen={mobileMenuOpen}
        onOpenDrawer={() => setMobileMenuOpen(true)}
        onCloseDrawer={() => setMobileMenuOpen(false)}
      />

      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
    </div>
  );
}
