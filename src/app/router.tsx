import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  isModuleAvailableForCategory,
  moduleRegistry,
  type ModuleManifest,
} from '../lib/module-registry';
import { useAuthStore } from '../lib/store/useAuthStore';
import { usePermission } from '../lib/rbac/usePermission';
import { AppLayout } from './layouts/AppLayout';
import { fetchAuthMeApi } from '../modules/auth/services/authApi';
import { ForbiddenPage } from '../components/shared/ForbiddenPage';
import { NotFoundPage } from '../components/shared/NotFoundPage';
import { UpgradePlanView } from '../components/shared/UpgradePlanView';
import { Button, GlassCard, Skeleton } from '../components/ui';

const LoginPage = lazy(() => import('../modules/auth/pages/LoginPage'));
const ForgotPasswordPage = lazy(() => import('../modules/auth/pages/ForgotPasswordPage'));

// Stage 6 SaaS RBAC, Plans, Security & Notifications pages
const PlansPage = lazy(() => import('../modules/saas/pages/PlansPage'));
const TenantsPage = lazy(() => import('../modules/saas/pages/TenantsPage'));
const TenantDetailPage = lazy(() => import('../modules/saas/pages/TenantDetailPage'));
const PermissionCatalogPage = lazy(() => import('../modules/saas/pages/PermissionCatalogPage'));
const GlobalAuditLogsPage = lazy(() => import('../modules/saas/pages/GlobalAuditLogsPage'));
const AdminSubscriptionPage = lazy(() => import('../modules/saas/pages/AdminSubscriptionPage'));
const AdminRolesPage = lazy(() => import('../modules/saas/pages/AdminRolesPage'));
const AdminUsersPage = lazy(() => import('../modules/saas/pages/AdminUsersPage'));
const TenantAuditLogsPage = lazy(() => import('../modules/saas/pages/TenantAuditLogsPage'));
const SecuritySettingsPage = lazy(() => import('../modules/saas/pages/SecuritySettingsPage'));
const NotificationsPage = lazy(() => import('../modules/saas/pages/NotificationsPage'));

// CRM: Lead Acquisition & Customer Journey Module
const CrmLeadsPage = lazy(() => import('../modules/crm-journey/pages/CrmLeadsPage'));
const CrmLeadDetailPage = lazy(() => import('../modules/crm-journey/pages/CrmLeadDetailPage'));
const CrmTasksPage = lazy(() => import('../modules/crm-journey/pages/CrmTasksPage'));
const CrmChannelsPage = lazy(() => import('../modules/crm-journey/pages/CrmChannelsPage'));
const CrmJourneysPage = lazy(() => import('../modules/crm-journey/pages/CrmJourneysPage'));
const CrmJourneyBuilderPage = lazy(() => import('../modules/crm-journey/pages/CrmJourneyBuilderPage'));
const CrmSchedulesPage = lazy(() => import('../modules/crm-journey/pages/CrmSchedulesPage'));
const CrmTemplatesPage = lazy(() => import('../modules/crm-journey/pages/CrmTemplatesPage'));
const CrmQueuePage = lazy(() => import('../modules/crm-journey/pages/CrmQueuePage'));
const CrmReportsPage = lazy(() => import('../modules/crm-journey/pages/CrmReportsPage'));
const CrmCustomersAliasPage = lazy(() => import('../modules/customers/pages/CustomersPage'));

function PageLoader() {
  return (
    <div className="flex flex-col gap-5 py-4">
      <Skeleton className="h-9 w-64" />
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Skeleton className="h-28 rounded-3xl" />
        <Skeleton className="h-28 rounded-3xl" />
        <Skeleton className="h-28 rounded-3xl" />
        <Skeleton className="h-28 rounded-3xl" />
      </div>
      <Skeleton className="h-72 rounded-3xl" />
    </div>
  );
}

function ModuleGuard({ manifest }: { manifest: ModuleManifest }) {
  const { t } = useTranslation();
  const { can, hasPlan } = usePermission();
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());
  const effectiveCategoryId = activeWebsite?.categoryId || activeOrg.categoryId;
  const effectiveSubCategoryId =
    activeWebsite?.subCategoryId || activeOrg.subCategoryId;

  if (!can(manifest.permissions)) {
    return <ForbiddenPage />;
  }

  if (
    !isModuleAvailableForCategory(
      manifest,
      effectiveCategoryId,
      effectiveSubCategoryId
    )
  ) {
    return (
      <GlassCard className="max-w-xl mx-auto my-8 text-center flex flex-col items-center gap-4">
        <h1 className="text-xl font-bold text-[var(--wo-text-primary)]">
          Bu modul aktiv kateqoriya üçün əlçatan deyil
        </h1>
        <p className="text-sm text-[var(--wo-text-muted)] leading-relaxed">
          &ldquo;{t(manifest.labelKey)}&rdquo; bölməsi yalnız Restoran və Kafe, Otel,
          Qida Çatdırılması, Şirniyyat, Katering və əlaqəli qida/qonaqpərvərlik
          kateqoriyalarında aktiv olur.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Link to="/erp/organizations">
            <Button variant="secondary">Müəssisələr və Kateqoriyalar</Button>
          </Link>
          <Link to="/">
            <Button>Ana Səhifəyə qayıt</Button>
          </Link>
        </div>
      </GlassCard>
    );
  }

  if (manifest.planRequired && !hasPlan(manifest.planRequired)) {
    return (
      <UpgradePlanView
        moduleName={t(manifest.labelKey)}
        requiredPlan={manifest.planRequired}
      />
    );
  }

  const ModuleComponent = manifest.component;
  return (
    <Suspense fallback={<PageLoader />}>
      <ModuleComponent />
    </Suspense>
  );
}

function ProtectedShell() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const syncAuthUser = useAuthStore((s) => s.syncAuthUser);
  const setSaasContext = useAuthStore((s) => s.setSaasContext);
  const wasUnauthenticatedOnMountRef = useRef(!isAuthenticated);
  const [checkingCookie, setCheckingCookie] = useState(!isAuthenticated);

  useEffect(() => {
    if (isAuthenticated) {
      setCheckingCookie(false);
      return;
    }
    if (!wasUnauthenticatedOnMountRef.current) {
      setCheckingCookie(false);
      return;
    }
    wasUnauthenticatedOnMountRef.current = false;
    let active = true;
    setCheckingCookie(true);
    fetchAuthMeApi(null)
      .then((me) => {
        if (!active) return;
        if (me.user?.id) {
          syncAuthUser({
            token: me.token ?? null,
            user: me.user,
            databaseDriver: me.databaseDriver,
          });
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
        }
      })
      .catch(() => {
        // No valid cookie session; fall through to /login redirect
      })
      .finally(() => {
        if (active) setCheckingCookie(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, syncAuthUser, setSaasContext]);

  if (!isAuthenticated) {
    if (checkingCookie) {
      return (
        <div className="min-h-screen bg-[var(--wo-canvas)] px-6 py-10 max-w-6xl mx-auto">
          <PageLoader />
        </div>
      );
    }
    return <Navigate to="/login" replace />;
  }
  return <AppLayout />;
}

function SuperAdminGuard({ children }: { children: React.ReactNode }) {
  const role = useAuthStore((s) => s.user.role);
  if (role !== 'SuperAdmin') {
    return <ForbiddenPage />;
  }
  return <Suspense fallback={<PageLoader />}>{children}</Suspense>;
}

function LazyRoute({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PageLoader />}>{children}</Suspense>;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={
            <Suspense fallback={<PageLoader />}>
              <LoginPage />
            </Suspense>
          }
        />
        <Route path="/register" element={<Navigate to="/login" replace />} />
        <Route
          path="/forgot-password"
          element={
            <Suspense fallback={<PageLoader />}>
              <ForgotPasswordPage />
            </Suspense>
          }
        />

        {/* Routes Auto-Generated from Single Module Registry */}
        <Route element={<ProtectedShell />}>
          {moduleRegistry.map((manifest) => (
            <Route
              key={manifest.id}
              path={manifest.route === '/' ? '/' : `${manifest.route}/*`}
              element={<ModuleGuard manifest={manifest} />}
            />
          ))}
          {/* SuperAdmin SaaS Routes */}
          <Route
            path="/superadmin/plans"
            element={
              <SuperAdminGuard>
                <PlansPage />
              </SuperAdminGuard>
            }
          />
          <Route
            path="/superadmin/tenants"
            element={
              <SuperAdminGuard>
                <TenantsPage />
              </SuperAdminGuard>
            }
          />
          <Route
            path="/superadmin/tenants/:tenantId"
            element={
              <SuperAdminGuard>
                <TenantDetailPage />
              </SuperAdminGuard>
            }
          />
          <Route
            path="/superadmin/permissions"
            element={
              <SuperAdminGuard>
                <PermissionCatalogPage />
              </SuperAdminGuard>
            }
          />
          <Route
            path="/superadmin/audit-logs"
            element={
              <SuperAdminGuard>
                <GlobalAuditLogsPage />
              </SuperAdminGuard>
            }
          />

          {/* Tenant Admin Routes */}
          <Route
            path="/admin/subscription"
            element={
              <LazyRoute>
                <AdminSubscriptionPage />
              </LazyRoute>
            }
          />
          <Route
            path="/admin/roles"
            element={
              <LazyRoute>
                <AdminRolesPage />
              </LazyRoute>
            }
          />
          <Route
            path="/admin/users"
            element={
              <LazyRoute>
                <AdminUsersPage />
              </LazyRoute>
            }
          />
          <Route
            path="/admin/audit-logs"
            element={
              <LazyRoute>
                <TenantAuditLogsPage />
              </LazyRoute>
            }
          />

          {/* Security / Optional 2FA & Notifications */}
          <Route
            path="/settings/security"
            element={
              <LazyRoute>
                <SecuritySettingsPage />
              </LazyRoute>
            }
          />
          <Route
            path="/notifications"
            element={
              <LazyRoute>
                <NotificationsPage />
              </LazyRoute>
            }
          />

          {/* CRM: Lead Acquisition & Customer Journey */}
          <Route path="/crm/leads" element={<LazyRoute><CrmLeadsPage /></LazyRoute>} />
          <Route path="/crm/leads/:id" element={<LazyRoute><CrmLeadDetailPage /></LazyRoute>} />
          <Route path="/crm/tasks" element={<LazyRoute><CrmTasksPage /></LazyRoute>} />
          <Route path="/crm/channels" element={<LazyRoute><CrmChannelsPage /></LazyRoute>} />
          <Route path="/crm/journeys" element={<LazyRoute><CrmJourneysPage /></LazyRoute>} />
          <Route path="/crm/journeys/:id" element={<LazyRoute><CrmJourneyBuilderPage /></LazyRoute>} />
          <Route path="/crm/schedules" element={<LazyRoute><CrmSchedulesPage /></LazyRoute>} />
          <Route path="/crm/templates" element={<LazyRoute><CrmTemplatesPage /></LazyRoute>} />
          <Route path="/crm/queue" element={<LazyRoute><CrmQueuePage /></LazyRoute>} />
          <Route path="/crm/reports" element={<LazyRoute><CrmReportsPage /></LazyRoute>} />
          <Route path="/crm/customers" element={<LazyRoute><CrmCustomersAliasPage /></LazyRoute>} />

          <Route path="/403" element={<ForbiddenPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
