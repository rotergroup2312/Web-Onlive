import { create } from 'zustand';
import {
  DEFAULT_CATEGORY_ID,
  DEFAULT_SUBCATEGORY_ID,
  getCategoryLabel,
} from '../../config/site-categories';
import type { Permission, PlanTier, Role } from '../rbac/types';

export interface WebsiteTenant {
  id: string;
  organizationId: string;
  name: string;
  domain: string;
  themeId: string;
  status: 'published' | 'draft';
  categoryId?: string;
  subCategoryId?: string;
  description?: string;
  createdAt?: string;
}

export interface OrganizationTenant {
  id: string;
  name: string;
  industry: string;
  categoryId: string;
  subCategoryId: string;
  plan: PlanTier;
  city: string;
  description?: string;
  createdAt?: string;
  websites: WebsiteTenant[];
}

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  title: string;
  role: Role;
  customPermissions: Permission[];
}

export interface CreateOrganizationPayload {
  name: string;
  categoryId?: string;
  subCategoryId?: string;
  city?: string;
  plan?: PlanTier;
  description?: string;
  createInitialWebsite?: boolean;
  initialSiteName?: string;
  initialSiteDomain?: string;
  initialSiteThemeId?: string;
  switchToNew?: boolean;
}

export interface CreateWebsitePayload {
  organizationId: string;
  name: string;
  domain?: string;
  themeId?: string;
  status?: 'published' | 'draft';
  categoryId?: string;
  subCategoryId?: string;
  description?: string;
  switchToNew?: boolean;
}

export const SEED_ORGANIZATIONS: OrganizationTenant[] = [];

const LEGACY_FAKE_ORG_IDS = new Set([
  'org-baku-elektronika',
  'org-randevu-group',
]);
const TENANTS_STORAGE_KEY = 'web-onlive-tenants-v2';
const AUTH_STORAGE_KEY = 'web-onlive-auth-v1';

interface PersistedAuthState {
  sessionToken: string | null;
  authDatabaseDriver: 'mysql' | 'sqlite';
  user: AuthUser;
  tenantId: string | null;
  tenantName: string | null;
  tenantRoleName: string | null;
  permissionsVersion: number;
  twoFactorEnabled: boolean;
  effectivePermissions: string[];
  deniedOverrideCodes: string[];
  subscription: import('../../modules/saas/types').SubscriptionSummaryDto | null;
}

const EMPTY_ORGANIZATION_FALLBACK: OrganizationTenant = {
  id: '',
  name: 'Müəssisə yaradılmayıb',
  industry: '',
  categoryId: DEFAULT_CATEGORY_ID,
  subCategoryId: DEFAULT_SUBCATEGORY_ID,
  plan: 'starter',
  city: '',
  websites: [],
};

const EMPTY_WEBSITE_FALLBACK: WebsiteTenant = {
  id: '',
  organizationId: '',
  name: 'Sayt əlavə edilməyib',
  domain: '',
  themeId: 'modern',
  status: 'draft',
  categoryId: DEFAULT_CATEGORY_ID,
  subCategoryId: DEFAULT_SUBCATEGORY_ID,
};

interface PersistedTenants {
  organizations: OrganizationTenant[];
  activeOrganizationId: string;
  activeWebsiteId: string;
}

function loadPersistedTenants(): PersistedTenants {
  const fallback: PersistedTenants = {
    organizations: [],
    activeOrganizationId: '',
    activeWebsiteId: '',
  };
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    // Purge legacy seeded tenant cache
    window.localStorage.removeItem('web-onlive-tenants-v1');
    const raw = window.localStorage.getItem(TENANTS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedTenants>;
    if (!Array.isArray(parsed.organizations)) {
      return fallback;
    }
    const orgs: OrganizationTenant[] = parsed.organizations
      .filter((org) => org && org.id && !LEGACY_FAKE_ORG_IDS.has(org.id))
      .map((org) => ({
        ...org,
        categoryId: org.categoryId || DEFAULT_CATEGORY_ID,
        subCategoryId: org.subCategoryId || DEFAULT_SUBCATEGORY_ID,
        websites: Array.isArray(org.websites) ? org.websites : [],
      }));
    if (orgs.length === 0) return fallback;
    const activeOrg =
      orgs.find((o) => o.id === parsed.activeOrganizationId) ?? orgs[0];
    const activeSite =
      activeOrg.websites.find((w) => w.id === parsed.activeWebsiteId) ??
      activeOrg.websites[0];
    return {
      organizations: orgs,
      activeOrganizationId: activeOrg.id,
      activeWebsiteId: activeSite?.id ?? '',
    };
  } catch {
    return fallback;
  }
}

function savePersistedTenants(data: PersistedTenants): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(TENANTS_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

const AZ_CHAR_MAP: Record<string, string> = {
  ə: 'e',
  ğ: 'g',
  ı: 'i',
  ö: 'o',
  ü: 'u',
  ç: 'c',
  ş: 's',
};

function transliterateAz(input: string): string {
  return input
    .toLocaleLowerCase('az')
    .replace(/[əğıöüçş]/g, (ch) => AZ_CHAR_MAP[ch] ?? ch)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function normalizeDomainSlug(raw: string): { name: string; domain: string } {
  const cleaned = transliterateAz(raw.trim())
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  if (!cleaned) {
    return { name: 'yeni-sayt.az', domain: 'https://yeni-sayt.az' };
  }
  const hasDot = cleaned.includes('.');
  const host = hasDot
    ? cleaned.replace(/[^a-z0-9.-]/g, '')
    : `${cleaned.replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'sayt'}.az`;
  return { name: host, domain: `https://${host}` };
}

const DEFAULT_USER: AuthUser = {
  id: '',
  fullName: '',
  email: '',
  title: '',
  role: 'User',
  customPermissions: [],
};

function loadPersistedAuth(): PersistedAuthState {
  const fallback: PersistedAuthState = {
    sessionToken: null,
    authDatabaseDriver: 'sqlite',
    user: DEFAULT_USER,
    tenantId: null,
    tenantName: null,
    tenantRoleName: null,
    permissionsVersion: 1,
    twoFactorEnabled: false,
    effectivePermissions: [],
    deniedOverrideCodes: [],
    subscription: null,
  };
  if (typeof window === 'undefined') {
    return fallback;
  }
  let raw: string | null = null;
  try {
    raw = window.localStorage?.getItem(AUTH_STORAGE_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (!raw) {
    try {
      raw = window.sessionStorage?.getItem(AUTH_STORAGE_KEY) ?? null;
    } catch {
      raw = null;
    }
  }
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedAuthState>;
    const token =
      typeof parsed.sessionToken === 'string' && parsed.sessionToken.trim().length > 0
        ? parsed.sessionToken.trim()
        : null;
    if (!token || !parsed.user || !parsed.user.id) {
      return fallback;
    }
    return {
      sessionToken: token,
      authDatabaseDriver: parsed.authDatabaseDriver === 'mysql' ? 'mysql' : 'sqlite',
      user: {
        id: parsed.user.id,
        fullName: parsed.user.fullName || '',
        email: parsed.user.email || '',
        title: parsed.user.title || '',
        role: parsed.user.role || 'User',
        customPermissions: Array.isArray(parsed.user.customPermissions)
          ? parsed.user.customPermissions
          : [],
      },
      tenantId: parsed.tenantId ?? null,
      tenantName: parsed.tenantName ?? null,
      tenantRoleName: parsed.tenantRoleName ?? null,
      permissionsVersion:
        typeof parsed.permissionsVersion === 'number' ? parsed.permissionsVersion : 1,
      twoFactorEnabled: Boolean(parsed.twoFactorEnabled),
      effectivePermissions: Array.isArray(parsed.effectivePermissions)
        ? parsed.effectivePermissions
        : [],
      deniedOverrideCodes: Array.isArray(parsed.deniedOverrideCodes)
        ? parsed.deniedOverrideCodes
        : [],
      subscription: parsed.subscription ?? null,
    };
  } catch {
    return fallback;
  }
}

function savePersistedAuth(data: PersistedAuthState): void {
  if (typeof window === 'undefined') return;
  if (!data.sessionToken || !data.user?.id) {
    clearPersistedAuth();
    return;
  }
  const serialized = JSON.stringify(data);
  try {
    window.localStorage?.setItem(AUTH_STORAGE_KEY, serialized);
  } catch {
    // ignore storage quota/privacy errors
  }
  try {
    window.sessionStorage?.setItem(AUTH_STORAGE_KEY, serialized);
  } catch {
    // ignore storage quota/privacy errors
  }
}

function clearPersistedAuth(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  try {
    window.sessionStorage?.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

interface AuthTenantState {
  isAuthenticated: boolean;
  sessionToken: string | null;
  authDatabaseDriver: 'mysql' | 'sqlite';
  user: AuthUser;
  tenantId: string | null;
  tenantName: string | null;
  tenantRoleName: string | null;
  permissionsVersion: number;
  twoFactorEnabled: boolean;
  effectivePermissions: string[];
  deniedOverrideCodes: string[];
  subscription: import('../../modules/saas/types').SubscriptionSummaryDto | null;
  organizations: OrganizationTenant[];
  activeOrganizationId: string;
  activeWebsiteId: string;
  featureFlags: Record<string, boolean>;
  setSaasContext: (ctx: {
    tenantId?: string | null;
    tenantName?: string | null;
    tenantRoleName?: string | null;
    permissionsVersion?: number;
    twoFactorEnabled?: boolean;
    effectivePermissions?: string[];
    deniedOverrideCodes?: string[];
    subscription?: import('../../modules/saas/types').SubscriptionSummaryDto | null;
  }) => void;
  setAuthSession: (payload: {
    token: string;
    user: {
      id: string;
      fullName: string;
      email: string;
      role: Role;
      title: string;
      organizationId: string;
      organizationName: string;
      websiteId: string;
    };
    databaseDriver?: 'mysql' | 'sqlite';
  }) => void;
  syncAuthUser: (payload: {
    token?: string | null;
    user: {
      id: string;
      fullName: string;
      email: string;
      role: Role;
      title: string;
      organizationId?: string;
      organizationName?: string;
      websiteId?: string;
    };
    databaseDriver?: 'mysql' | 'sqlite';
  }) => void;
  login: (email: string, fullName?: string) => void;
  register: (payload: { fullName: string; email: string; companyName: string }) => void;
  logout: () => void;
  setRole: (role: Role) => void;
  setActiveTenant: (organizationId: string, websiteId?: string) => void;
  upgradeActivePlan: (plan: PlanTier) => void;
  createOrganization: (payload: CreateOrganizationPayload) => OrganizationTenant;
  updateOrganization: (
    organizationId: string,
    patch: Partial<
      Pick<
        OrganizationTenant,
        'name' | 'categoryId' | 'subCategoryId' | 'city' | 'plan' | 'description'
      >
    >
  ) => void;
  deleteOrganization: (organizationId: string) => boolean;
  createWebsite: (payload: CreateWebsitePayload) => WebsiteTenant | null;
  updateWebsite: (
    organizationId: string,
    websiteId: string,
    patch: Partial<
      Pick<
        WebsiteTenant,
        'name' | 'domain' | 'themeId' | 'status' | 'categoryId' | 'subCategoryId' | 'description'
      >
    >
  ) => void;
  deleteWebsite: (organizationId: string, websiteId: string) => void;
  setOrganizations: (
    organizations: OrganizationTenant[],
    switchTo?: { organizationId?: string; websiteId?: string }
  ) => void;
  getActiveOrganization: () => OrganizationTenant;
  getActiveWebsite: () => WebsiteTenant;
}

const initialTenants = loadPersistedTenants();
const initialAuth = loadPersistedAuth();

export const useAuthStore = create<AuthTenantState>((set, get) => ({
  isAuthenticated: Boolean(initialAuth.sessionToken && initialAuth.user.id),
  sessionToken: initialAuth.sessionToken,
  authDatabaseDriver: initialAuth.authDatabaseDriver,
  user: initialAuth.user,
  tenantId: initialAuth.tenantId,
  tenantName: initialAuth.tenantName,
  tenantRoleName: initialAuth.tenantRoleName,
  permissionsVersion: initialAuth.permissionsVersion,
  twoFactorEnabled: initialAuth.twoFactorEnabled,
  effectivePermissions: initialAuth.effectivePermissions,
  deniedOverrideCodes: initialAuth.deniedOverrideCodes,
  subscription: initialAuth.subscription,
  organizations: initialTenants.organizations,
  activeOrganizationId: initialTenants.activeOrganizationId,
  activeWebsiteId: initialTenants.activeWebsiteId,
  featureFlags: {},

  setSaasContext: (ctx) =>
    set((state) => {
      const next = {
        tenantId: ctx.tenantId !== undefined ? ctx.tenantId : state.tenantId,
        tenantName: ctx.tenantName !== undefined ? ctx.tenantName : state.tenantName,
        tenantRoleName:
          ctx.tenantRoleName !== undefined ? ctx.tenantRoleName : state.tenantRoleName,
        permissionsVersion:
          ctx.permissionsVersion !== undefined
            ? ctx.permissionsVersion
            : state.permissionsVersion,
        twoFactorEnabled:
          ctx.twoFactorEnabled !== undefined
            ? ctx.twoFactorEnabled
            : state.twoFactorEnabled,
        effectivePermissions:
          ctx.effectivePermissions !== undefined
            ? ctx.effectivePermissions
            : state.effectivePermissions,
        deniedOverrideCodes:
          ctx.deniedOverrideCodes !== undefined
            ? ctx.deniedOverrideCodes
            : state.deniedOverrideCodes,
        subscription:
          ctx.subscription !== undefined ? ctx.subscription : state.subscription,
      };
      savePersistedAuth({
        sessionToken: state.sessionToken,
        authDatabaseDriver: state.authDatabaseDriver,
        user: state.user,
        ...next,
      });
      return next;
    }),

  setAuthSession: ({ token, user: authUser, databaseDriver }) =>
    set((state) => {
      let organizations = state.organizations;
      let activeOrganizationId = state.activeOrganizationId;
      let activeWebsiteId = state.activeWebsiteId;

      if (authUser.organizationId) {
        const existingOrg = organizations.find(
          (o) => o.id === authUser.organizationId
        );
        if (existingOrg) {
          activeOrganizationId = existingOrg.id;
          activeWebsiteId =
            existingOrg.websites.find((w) => w.id === authUser.websiteId)?.id ??
            existingOrg.websites[0]?.id ??
            activeWebsiteId;
        } else {
          const { name: siteName, domain: siteDomain } = normalizeDomainSlug(
            authUser.organizationName || 'webonlive'
          );
          const createdSiteId = authUser.websiteId || `site-${Date.now()}`;
          const newOrg: OrganizationTenant = {
            id: authUser.organizationId,
            name: authUser.organizationName || 'Yeni Təşkilat',
            industry: getCategoryLabel(DEFAULT_CATEGORY_ID, DEFAULT_SUBCATEGORY_ID),
            categoryId: DEFAULT_CATEGORY_ID,
            subCategoryId: DEFAULT_SUBCATEGORY_ID,
            plan: authUser.role === 'SuperAdmin' ? 'pro' : 'starter',
            city: 'Bakı',
            createdAt: new Date().toISOString(),
            websites: [
              {
                id: createdSiteId,
                organizationId: authUser.organizationId,
                name: siteName,
                domain: siteDomain,
                themeId: 'modern',
                status: 'draft',
                categoryId: DEFAULT_CATEGORY_ID,
                subCategoryId: DEFAULT_SUBCATEGORY_ID,
                createdAt: new Date().toISOString(),
              },
            ],
          };
          organizations = [newOrg, ...organizations];
          activeOrganizationId = newOrg.id;
          activeWebsiteId = createdSiteId;
          savePersistedTenants({
            organizations,
            activeOrganizationId,
            activeWebsiteId,
          });
        }
      }

      const nextUser: AuthUser = {
        id: authUser.id,
        fullName: authUser.fullName,
        email: authUser.email,
        title: authUser.title,
        role: authUser.role,
        customPermissions: [],
      };
      const nextDriver = databaseDriver ?? state.authDatabaseDriver;
      savePersistedAuth({
        sessionToken: token,
        authDatabaseDriver: nextDriver,
        user: nextUser,
        tenantId: state.tenantId,
        tenantName: state.tenantName,
        tenantRoleName: state.tenantRoleName,
        permissionsVersion: state.permissionsVersion,
        twoFactorEnabled: state.twoFactorEnabled,
        effectivePermissions: state.effectivePermissions,
        deniedOverrideCodes: state.deniedOverrideCodes,
        subscription: state.subscription,
      });

      return {
        isAuthenticated: true,
        sessionToken: token,
        authDatabaseDriver: nextDriver,
        user: nextUser,
        organizations,
        activeOrganizationId,
        activeWebsiteId,
      };
    }),

  syncAuthUser: ({ user: authUser, databaseDriver, token }) =>
    set((state) => {
      const nextToken = token !== undefined ? token : state.sessionToken;
      const nextDriver = databaseDriver ?? state.authDatabaseDriver;
      const nextUser: AuthUser = {
        id: authUser.id,
        fullName: authUser.fullName,
        email: authUser.email,
        title: authUser.title,
        role: authUser.role,
        customPermissions: state.user.customPermissions ?? [],
      };
      savePersistedAuth({
        sessionToken: nextToken,
        authDatabaseDriver: nextDriver,
        user: nextUser,
        tenantId: state.tenantId,
        tenantName: state.tenantName,
        tenantRoleName: state.tenantRoleName,
        permissionsVersion: state.permissionsVersion,
        twoFactorEnabled: state.twoFactorEnabled,
        effectivePermissions: state.effectivePermissions,
        deniedOverrideCodes: state.deniedOverrideCodes,
        subscription: state.subscription,
      });
      return {
        isAuthenticated: Boolean(nextUser.id),
        sessionToken: nextToken,
        authDatabaseDriver: nextDriver,
        user: nextUser,
      };
    }),

  login: (email, fullName) =>
    set((state) => ({
      isAuthenticated: true,
      user: {
        ...state.user,
        email,
        fullName: fullName || state.user.fullName,
      },
    })),

  register: ({ fullName, email, companyName }) => {
    const newOrgId = `org-${Date.now()}`;
    const { name: siteName, domain: siteDomain } = normalizeDomainSlug(companyName);
    const newSiteId = `site-${Date.now()}`;
    const newOrg: OrganizationTenant = {
      id: newOrgId,
      name: companyName,
      industry: getCategoryLabel(DEFAULT_CATEGORY_ID, DEFAULT_SUBCATEGORY_ID),
      categoryId: DEFAULT_CATEGORY_ID,
      subCategoryId: DEFAULT_SUBCATEGORY_ID,
      plan: 'starter',
      city: 'Bakı',
      createdAt: new Date().toISOString(),
      websites: [
        {
          id: newSiteId,
          organizationId: newOrgId,
          name: siteName,
          domain: siteDomain,
          themeId: 'modern',
          status: 'draft',
          categoryId: DEFAULT_CATEGORY_ID,
          subCategoryId: DEFAULT_SUBCATEGORY_ID,
          createdAt: new Date().toISOString(),
        },
      ],
    };
    set((state) => {
      const organizations = [newOrg, ...state.organizations];
      savePersistedTenants({
        organizations,
        activeOrganizationId: newOrgId,
        activeWebsiteId: newSiteId,
      });
      return {
        isAuthenticated: true,
        user: {
          ...state.user,
          id: `usr-${Date.now()}`,
          fullName,
          email,
          role: 'Admin',
        },
        organizations,
        activeOrganizationId: newOrgId,
        activeWebsiteId: newSiteId,
      };
    });
  },

  logout: () => {
    clearPersistedAuth();
    set({
      isAuthenticated: false,
      sessionToken: null,
      user: DEFAULT_USER,
      tenantId: null,
      tenantName: null,
      tenantRoleName: null,
      permissionsVersion: 1,
      twoFactorEnabled: false,
      effectivePermissions: [],
      deniedOverrideCodes: [],
      subscription: null,
    });
  },

  setRole: (role) =>
    set((state) => {
      const nextUser = { ...state.user, role };
      savePersistedAuth({
        sessionToken: state.sessionToken,
        authDatabaseDriver: state.authDatabaseDriver,
        user: nextUser,
        tenantId: state.tenantId,
        tenantName: state.tenantName,
        tenantRoleName: state.tenantRoleName,
        permissionsVersion: state.permissionsVersion,
        twoFactorEnabled: state.twoFactorEnabled,
        effectivePermissions: state.effectivePermissions,
        deniedOverrideCodes: state.deniedOverrideCodes,
        subscription: state.subscription,
      });
      return { user: nextUser };
    }),

  setActiveTenant: (organizationId, websiteId) => {
    const state = get();
    const org = state.organizations.find((o) => o.id === organizationId);
    if (!org) return;
    const nextSite =
      org.websites.find((w) => w.id === websiteId) ?? org.websites[0];
    const nextWebsiteId = nextSite?.id ?? '';
    savePersistedTenants({
      organizations: state.organizations,
      activeOrganizationId: org.id,
      activeWebsiteId: nextWebsiteId,
    });
    set({
      activeOrganizationId: org.id,
      activeWebsiteId: nextWebsiteId,
    });
  },

  upgradeActivePlan: (plan) =>
    set((state) => {
      const organizations = state.organizations.map((org) =>
        org.id === state.activeOrganizationId ? { ...org, plan } : org
      );
      savePersistedTenants({
        organizations,
        activeOrganizationId: state.activeOrganizationId,
        activeWebsiteId: state.activeWebsiteId,
      });
      return { organizations };
    }),

  createOrganization: (payload) => {
    const categoryId = payload.categoryId || DEFAULT_CATEGORY_ID;
    const subCategoryId = payload.subCategoryId || DEFAULT_SUBCATEGORY_ID;
    const now = new Date().toISOString();
    const orgId = `org-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const shouldCreateSite = payload.createInitialWebsite !== false;
    const websites: WebsiteTenant[] = [];

    if (shouldCreateSite) {
      const normalized = normalizeDomainSlug(
        payload.initialSiteDomain || payload.initialSiteName || payload.name
      );
      websites.push({
        id: `site-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        organizationId: orgId,
        name: payload.initialSiteName?.trim() || normalized.name,
        domain: normalized.domain,
        themeId: payload.initialSiteThemeId || 'modern',
        status: 'draft',
        categoryId,
        subCategoryId,
        createdAt: now,
      });
    }

    const newOrg: OrganizationTenant = {
      id: orgId,
      name: payload.name.trim(),
      industry: getCategoryLabel(categoryId, subCategoryId),
      categoryId,
      subCategoryId,
      plan: payload.plan ?? 'pro',
      city: payload.city?.trim() || 'Bakı',
      description: payload.description?.trim() || '',
      createdAt: now,
      websites,
    };

    set((state) => {
      const organizations = [newOrg, ...state.organizations];
      const shouldSwitch = payload.switchToNew !== false;
      const activeOrganizationId = shouldSwitch ? newOrg.id : state.activeOrganizationId;
      const activeWebsiteId = shouldSwitch
        ? websites[0]?.id ?? ''
        : state.activeWebsiteId;
      savePersistedTenants({
        organizations,
        activeOrganizationId,
        activeWebsiteId,
      });
      return { organizations, activeOrganizationId, activeWebsiteId };
    });

    return newOrg;
  },

  updateOrganization: (organizationId, patch) =>
    set((state) => {
      const organizations = state.organizations.map((org) => {
        if (org.id !== organizationId) return org;
        const prevCategoryId = org.categoryId;
        const prevSubCategoryId = org.subCategoryId;
        const nextCategoryId = patch.categoryId ?? org.categoryId;
        const nextSubCategoryId = patch.subCategoryId ?? org.subCategoryId;
        const categoryChanged =
          nextCategoryId !== prevCategoryId || nextSubCategoryId !== prevSubCategoryId;
        return {
          ...org,
          ...patch,
          categoryId: nextCategoryId,
          subCategoryId: nextSubCategoryId,
          industry: getCategoryLabel(nextCategoryId, nextSubCategoryId),
          websites: categoryChanged
            ? org.websites.map((site) =>
                site.categoryId === prevCategoryId &&
                site.subCategoryId === prevSubCategoryId
                  ? {
                      ...site,
                      categoryId: nextCategoryId,
                      subCategoryId: nextSubCategoryId,
                    }
                  : site
              )
            : org.websites,
        };
      });
      savePersistedTenants({
        organizations,
        activeOrganizationId: state.activeOrganizationId,
        activeWebsiteId: state.activeWebsiteId,
      });
      return { organizations };
    }),

  deleteOrganization: (organizationId) => {
    const state = get();
    const remaining = state.organizations.filter((o) => o.id !== organizationId);
    const nextActiveOrg =
      state.activeOrganizationId === organizationId
        ? remaining[0]
        : remaining.find((o) => o.id === state.activeOrganizationId) ?? remaining[0];
    const nextActiveOrgId = nextActiveOrg?.id ?? '';
    const nextActiveSiteId =
      state.activeOrganizationId === organizationId
        ? nextActiveOrg?.websites[0]?.id ?? ''
        : state.activeWebsiteId;
    savePersistedTenants({
      organizations: remaining,
      activeOrganizationId: nextActiveOrgId,
      activeWebsiteId: nextActiveSiteId,
    });
    set({
      organizations: remaining,
      activeOrganizationId: nextActiveOrgId,
      activeWebsiteId: nextActiveSiteId,
    });
    return true;
  },

  setOrganizations: (organizations, switchTo) =>
    set((state) => {
      const requestedOrgId = switchTo?.organizationId ?? state.activeOrganizationId;
      const activeOrg =
        organizations.find((o) => o.id === requestedOrgId) ?? organizations[0];
      const activeOrganizationId = activeOrg?.id ?? '';
      const requestedSiteId = switchTo?.websiteId ?? state.activeWebsiteId;
      const activeSite =
        activeOrg?.websites.find((w) => w.id === requestedSiteId) ??
        activeOrg?.websites[0];
      const activeWebsiteId = activeSite?.id ?? '';
      savePersistedTenants({
        organizations,
        activeOrganizationId,
        activeWebsiteId,
      });
      return { organizations, activeOrganizationId, activeWebsiteId };
    }),

  createWebsite: (payload) => {
    const state = get();
    const targetOrg = state.organizations.find((o) => o.id === payload.organizationId);
    if (!targetOrg) return null;

    const normalized = normalizeDomainSlug(payload.domain || payload.name);
    const newSite: WebsiteTenant = {
      id: `site-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      organizationId: targetOrg.id,
      name: payload.name.trim() || normalized.name,
      domain: normalized.domain,
      themeId: payload.themeId || 'modern',
      status: payload.status ?? 'draft',
      categoryId: payload.categoryId || targetOrg.categoryId || DEFAULT_CATEGORY_ID,
      subCategoryId:
        payload.subCategoryId || targetOrg.subCategoryId || DEFAULT_SUBCATEGORY_ID,
      description: payload.description?.trim() || '',
      createdAt: new Date().toISOString(),
    };

    const organizations = state.organizations.map((org) =>
      org.id === targetOrg.id
        ? { ...org, websites: [...org.websites, newSite] }
        : org
    );
    const shouldSwitch = payload.switchToNew !== false;
    const activeOrganizationId = shouldSwitch ? targetOrg.id : state.activeOrganizationId;
    const activeWebsiteId = shouldSwitch ? newSite.id : state.activeWebsiteId;

    savePersistedTenants({
      organizations,
      activeOrganizationId,
      activeWebsiteId,
    });
    set({ organizations, activeOrganizationId, activeWebsiteId });
    return newSite;
  },

  updateWebsite: (organizationId, websiteId, patch) =>
    set((state) => {
      const organizations = state.organizations.map((org) => {
        if (org.id !== organizationId) return org;
        return {
          ...org,
          websites: org.websites.map((site) =>
            site.id === websiteId ? { ...site, ...patch } : site
          ),
        };
      });
      savePersistedTenants({
        organizations,
        activeOrganizationId: state.activeOrganizationId,
        activeWebsiteId: state.activeWebsiteId,
      });
      return { organizations };
    }),

  deleteWebsite: (organizationId, websiteId) =>
    set((state) => {
      const organizations = state.organizations.map((org) => {
        if (org.id !== organizationId) return org;
        return {
          ...org,
          websites: org.websites.filter((w) => w.id !== websiteId),
        };
      });
      const activeOrg =
        organizations.find((o) => o.id === state.activeOrganizationId) ?? organizations[0];
      const activeWebsiteId =
        state.activeWebsiteId === websiteId
          ? activeOrg?.websites[0]?.id ?? ''
          : state.activeWebsiteId;
      savePersistedTenants({
        organizations,
        activeOrganizationId: activeOrg?.id ?? '',
        activeWebsiteId,
      });
      return { organizations, activeWebsiteId };
    }),

  getActiveOrganization: () => {
    const state = get();
    return (
      state.organizations.find((o) => o.id === state.activeOrganizationId) ??
      state.organizations[0] ??
      EMPTY_ORGANIZATION_FALLBACK
    );
  },

  getActiveWebsite: () => {
    const state = get();
    const org = state.getActiveOrganization();
    return (
      org.websites.find((w) => w.id === state.activeWebsiteId) ??
      org.websites[0] ??
      EMPTY_WEBSITE_FALLBACK
    );
  },
}));

