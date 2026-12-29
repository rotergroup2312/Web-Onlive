import { useAuthStore } from '../../../lib/store/useAuthStore';
import type {
  ActiveSessionDto,
  AuditLogItem,
  NotificationItemDto,
  PermissionCatalogItem,
  PlanDto,
  SubscriptionSummaryDto,
  TenantDetailDto,
  TenantOverviewItem,
  TenantRoleDto,
  TenantUserDto,
  TwoFactorStatusDto,
} from '../types';

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().sessionToken;
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((init.headers as Record<string, string>) || {}),
  };

  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(text || `HTTP ${res.status}`);
  }
  if (!res.ok) {
    const err = parsed as {
      message?: string;
      error?: string;
      issues?: Array<{ message?: string }>;
    };
    throw new Error(
      err.issues?.[0]?.message || err.message || err.error || `HTTP ${res.status}`
    );
  }
  return parsed as T;
}

// --- SuperAdmin: Permission Catalog ---
export async function fetchPermissionCatalog(includeInactive = true) {
  return apiRequest<{ items: PermissionCatalogItem[] }>(
    `/api/superadmin/permissions?includeInactive=${includeInactive ? 'true' : 'false'}`
  );
}

export async function createPermissionCatalogItem(payload: {
  moduleKey: string;
  moduleLabel: string;
  screenKey: string;
  screenLabel: string;
  actionKey: string;
  actionLabel: string;
  isCustom?: boolean;
  description?: string;
  sortOrder?: number;
}) {
  return apiRequest<{ item: PermissionCatalogItem }>('/api/superadmin/permissions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function togglePermissionCatalogItem(id: string, isActive: boolean) {
  return apiRequest<{ item: PermissionCatalogItem }>(
    `/api/superadmin/permissions/${encodeURIComponent(id)}/toggle`,
    { method: 'PATCH', body: JSON.stringify({ isActive }) }
  );
}

// --- SuperAdmin: Plans ---
export async function fetchPlans(includeInactive = true) {
  return apiRequest<{ items: PlanDto[] }>(
    `/api/superadmin/plans?includeInactive=${includeInactive ? 'true' : 'false'}`
  );
}

export async function createPlanApi(payload: Record<string, unknown>) {
  return apiRequest<{ plan: PlanDto }>('/api/superadmin/plans', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updatePlanApi(id: string, payload: Record<string, unknown>) {
  return apiRequest<{ plan: PlanDto }>(`/api/superadmin/plans/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function updatePlanPermissionsApi(id: string, permissionIds: string[]) {
  return apiRequest<{ plan: PlanDto }>(
    `/api/superadmin/plans/${encodeURIComponent(id)}/permissions`,
    { method: 'PUT', body: JSON.stringify({ permissionIds }) }
  );
}

export async function clonePlanApi(id: string) {
  return apiRequest<{ plan: PlanDto }>(
    `/api/superadmin/plans/${encodeURIComponent(id)}/clone`,
    { method: 'POST' }
  );
}

export async function togglePlanStatusApi(id: string, isActive: boolean) {
  return apiRequest<{ plan: PlanDto }>(
    `/api/superadmin/plans/${encodeURIComponent(id)}/status`,
    { method: 'PATCH', body: JSON.stringify({ isActive }) }
  );
}

// --- SuperAdmin: Tenants & Subscriptions ---
export async function fetchTenants() {
  return apiRequest<{ items: TenantOverviewItem[] }>('/api/superadmin/tenants');
}

export async function fetchTenantDetail(tenantId: string) {
  return apiRequest<{ tenant: TenantDetailDto }>(
    `/api/superadmin/tenants/${encodeURIComponent(tenantId)}`
  );
}

export async function createTenantAdminApi(payload: {
  tenantName: string;
  adminFullName: string;
  adminEmail: string;
  adminPassword: string;
  planId: string;
  useTrial: boolean;
}) {
  return apiRequest<{ tenant: TenantDetailDto }>('/api/superadmin/tenants', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function assignTenantPlanApi(
  tenantId: string,
  payload: { planId: string; useTrial?: boolean; endsAt?: string | null }
) {
  return apiRequest<{ tenant: TenantDetailDto }>(
    `/api/superadmin/tenants/${encodeURIComponent(tenantId)}/subscription`,
    { method: 'PUT', body: JSON.stringify(payload) }
  );
}

export async function extendTenantSubscriptionApi(
  tenantId: string,
  payload: { unit: 'DAY' | 'MONTH' | 'YEAR'; value: number }
) {
  return apiRequest<{ tenant: TenantDetailDto }>(
    `/api/superadmin/tenants/${encodeURIComponent(tenantId)}/subscription/extend`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export async function suspendTenantSubscriptionApi(tenantId: string, reason: string) {
  return apiRequest<{ tenant: TenantDetailDto }>(
    `/api/superadmin/tenants/${encodeURIComponent(tenantId)}/subscription/suspend`,
    { method: 'POST', body: JSON.stringify({ reason }) }
  );
}

export async function resumeTenantSubscriptionApi(tenantId: string) {
  return apiRequest<{ tenant: TenantDetailDto }>(
    `/api/superadmin/tenants/${encodeURIComponent(tenantId)}/subscription/resume`,
    { method: 'POST' }
  );
}

export async function saveTenantOverridesApi(
  tenantId: string,
  overrides: Array<{ permissionId: string; reason: string }>
) {
  return apiRequest<{ tenant: TenantDetailDto }>(
    `/api/superadmin/tenants/${encodeURIComponent(tenantId)}/overrides`,
    { method: 'PUT', body: JSON.stringify({ overrides }) }
  );
}

export async function fetchGlobalAuditLogs(params: Record<string, string | number | undefined>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  return apiRequest<{ total: number; items: AuditLogItem[] }>(
    `/api/superadmin/audit-logs?${qs.toString()}`
  );
}

export async function runExpirationCheckApi() {
  return apiRequest<{
    checkedCount: number;
    transitionedCount: number;
    notificationsCreated: number;
  }>('/api/superadmin/notifications/run-check', { method: 'POST' });
}

// --- Tenant (Admin) ---
export async function fetchTenantSubscription() {
  return apiRequest<{
    subscription: SubscriptionSummaryDto | null;
    permissionsVersion: number;
    deniedOverrideCodes: string[];
  }>('/api/tenant/subscription');
}

export async function fetchTenantAvailablePermissions() {
  return apiRequest<{ items: PermissionCatalogItem[] }>(
    '/api/tenant/available-permissions'
  );
}

export async function fetchTenantRoles() {
  return apiRequest<{ items: TenantRoleDto[] }>('/api/tenant/roles');
}

export async function createTenantRoleApi(payload: {
  name: string;
  description?: string;
  permissionIds: string[];
}) {
  return apiRequest<{ role: TenantRoleDto }>('/api/tenant/roles', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateTenantRoleApi(
  roleId: string,
  payload: { name?: string; description?: string; isActive?: boolean; permissionIds?: string[] }
) {
  return apiRequest<{ role: TenantRoleDto }>(
    `/api/tenant/roles/${encodeURIComponent(roleId)}`,
    { method: 'PUT', body: JSON.stringify(payload) }
  );
}

export async function cloneTenantRoleApi(roleId: string) {
  return apiRequest<{ role: TenantRoleDto }>(
    `/api/tenant/roles/${encodeURIComponent(roleId)}/clone`,
    { method: 'POST' }
  );
}

export async function deleteTenantRoleApi(roleId: string) {
  return apiRequest<{ deleted: boolean }>(
    `/api/tenant/roles/${encodeURIComponent(roleId)}`,
    { method: 'DELETE' }
  );
}

export async function fetchTenantUsers() {
  return apiRequest<{ items: TenantUserDto[] }>('/api/tenant/users');
}

export async function createTenantUserApi(payload: {
  fullName: string;
  email: string;
  password: string;
  title?: string;
  tenantRoleId: string;
}) {
  return apiRequest<{ user: TenantUserDto }>('/api/tenant/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateTenantUserApi(
  userId: string,
  payload: { fullName?: string; title?: string; tenantRoleId?: string; isActive?: boolean }
) {
  return apiRequest<{ user: TenantUserDto }>(
    `/api/tenant/users/${encodeURIComponent(userId)}`,
    { method: 'PUT', body: JSON.stringify(payload) }
  );
}

export async function resetTenantUserPasswordApi(userId: string, newPassword: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/tenant/users/${encodeURIComponent(userId)}/reset-password`,
    { method: 'POST', body: JSON.stringify({ newPassword }) }
  );
}

export async function deleteTenantUserApi(userId: string) {
  return apiRequest<{ deleted: boolean }>(
    `/api/tenant/users/${encodeURIComponent(userId)}`,
    { method: 'DELETE' }
  );
}

export async function fetchTenantAuditLogs(params: Record<string, string | number | undefined>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  return apiRequest<{ total: number; items: AuditLogItem[] }>(
    `/api/tenant/audit-logs?${qs.toString()}`
  );
}

// --- Tenant Organizations & Websites (server-enforced plan limits) ---
export interface ServerWebsiteDto {
  id: string;
  organizationId: string;
  name: string;
  domain: string;
  themeId: string;
  status: 'draft' | 'published';
  categoryId: string;
  subCategoryId: string;
  description: string;
  createdAt: string;
}

export interface ServerOrganizationDto {
  id: string;
  tenantId: string | null;
  name: string;
  industry: string;
  categoryId: string;
  subCategoryId: string;
  plan: string;
  city: string;
  description: string;
  createdAt: string;
  websites: ServerWebsiteDto[];
}

export interface TenantQuotaPayload {
  usage: { organizations: number; websites: number; users: number; storageMb: number } | null;
  limits: {
    maxOrganizations: number;
    maxWebsites: number;
    maxUsers: number;
    maxStorageMb: number;
  } | null;
}

export async function fetchTenantOrganizations() {
  return apiRequest<{ items: ServerOrganizationDto[] } & TenantQuotaPayload>(
    '/api/tenant/organizations'
  );
}

export async function createTenantOrganizationApi(payload: {
  name: string;
  city?: string;
  categoryId?: string;
  subCategoryId?: string;
  industry?: string;
  description?: string;
  createInitialWebsite?: boolean;
  initialSiteName?: string;
  initialSiteDomain?: string;
  initialSiteThemeId?: string;
}) {
  return apiRequest<{ organization: ServerOrganizationDto } & TenantQuotaPayload>(
    '/api/tenant/organizations',
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export async function updateTenantOrganizationApi(
  orgId: string,
  payload: {
    name?: string;
    city?: string;
    categoryId?: string;
    subCategoryId?: string;
    industry?: string;
    description?: string;
  }
) {
  return apiRequest<{ organization: ServerOrganizationDto }>(
    `/api/tenant/organizations/${encodeURIComponent(orgId)}`,
    { method: 'PUT', body: JSON.stringify(payload) }
  );
}

export async function deleteTenantOrganizationApi(orgId: string) {
  return apiRequest<{ deleted: boolean } & TenantQuotaPayload>(
    `/api/tenant/organizations/${encodeURIComponent(orgId)}`,
    { method: 'DELETE' }
  );
}

export async function createTenantWebsiteApi(payload: {
  organizationId: string;
  name: string;
  domain: string;
  themeId?: string;
  status?: 'draft' | 'published';
  categoryId?: string;
  subCategoryId?: string;
  description?: string;
}) {
  return apiRequest<{ website: ServerWebsiteDto } & TenantQuotaPayload>(
    '/api/tenant/websites',
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export async function updateTenantWebsiteApi(
  siteId: string,
  payload: {
    name?: string;
    domain?: string;
    themeId?: string;
    status?: 'draft' | 'published';
    categoryId?: string;
    subCategoryId?: string;
    description?: string;
  }
) {
  return apiRequest<{ website: ServerWebsiteDto }>(
    `/api/tenant/websites/${encodeURIComponent(siteId)}`,
    { method: 'PUT', body: JSON.stringify(payload) }
  );
}

export async function deleteTenantWebsiteApi(siteId: string) {
  return apiRequest<{ deleted: boolean } & TenantQuotaPayload>(
    `/api/tenant/websites/${encodeURIComponent(siteId)}`,
    { method: 'DELETE' }
  );
}

// --- Notifications ---
export async function fetchNotifications(unreadOnly = false) {
  return apiRequest<{ unreadCount: number; items: NotificationItemDto[] }>(
    `/api/notifications?unreadOnly=${unreadOnly ? 'true' : 'false'}`
  );
}

export async function markNotificationReadApi(id: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/notifications/${encodeURIComponent(id)}/read`,
    { method: 'PATCH' }
  );
}

export async function markAllNotificationsReadApi() {
  return apiRequest<{ ok: boolean; updatedCount: number }>(
    '/api/notifications/read-all',
    { method: 'POST' }
  );
}

// --- Security & Optional 2FA ---
export async function fetchTwoFactorStatus() {
  return apiRequest<TwoFactorStatusDto>('/api/auth/2fa/status');
}

export async function setupTwoFactorApi() {
  return apiRequest<{ secret: string; otpAuthUri: string }>('/api/auth/2fa/setup', {
    method: 'POST',
  });
}

export async function enableTwoFactorApi(code: string) {
  return apiRequest<{ enabled: boolean; verifiedAt: string; recoveryCodes: string[] }>(
    '/api/auth/2fa/enable',
    { method: 'POST', body: JSON.stringify({ code }) }
  );
}

export async function disableTwoFactorApi(payload: { password: string; code: string }) {
  return apiRequest<{ enabled: boolean }>('/api/auth/2fa/disable', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function regenerateRecoveryCodesApi(password: string) {
  return apiRequest<{ recoveryCodes: string[] }>(
    '/api/auth/2fa/recovery-codes/regenerate',
    { method: 'POST', body: JSON.stringify({ password }) }
  );
}

export async function changePasswordApi(payload: {
  currentPassword: string;
  newPassword: string;
}) {
  return apiRequest<{ ok: boolean }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchActiveSessions() {
  return apiRequest<{ items: ActiveSessionDto[] }>('/api/auth/sessions');
}

export async function revokeSessionApi(sessionId: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/auth/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' }
  );
}
