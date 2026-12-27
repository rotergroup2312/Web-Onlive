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

export const SEED_ORGANIZATIONS: OrganizationTenant[] = [
  {
    id: 'org-baku-elektronika',
    name: 'Bakı Elektronika MMC',
    industry: 'Onlayn Mağaza · Elektronika',
    categoryId: 'onlayn-magaza',
    subCategoryId: 'elektronika',
    plan: 'pro',
    city: 'Bakı',
    description: 'Elektronika pərakəndə və korporativ B2B satış şəbəkəsi.',
    createdAt: '2025-01-15T09:00:00Z',
    websites: [
      {
        id: 'site-baku-main',
        organizationId: 'org-baku-elektronika',
        name: 'bakuelektronika.az',
        domain: 'https://bakuelektronika.az',
        themeId: 'modern',
        status: 'published',
        categoryId: 'onlayn-magaza',
        subCategoryId: 'elektronika',
        createdAt: '2025-01-15T09:30:00Z',
      },
      {
        id: 'site-baku-b2b',
        organizationId: 'org-baku-elektronika',
        name: 'b2b.bakuelektronika.az',
        domain: 'https://b2b.bakuelektronika.az',
        themeId: 'elegant',
        status: 'published',
        categoryId: 'korporativ-sayt',
        subCategoryId: 'sirket-sayti',
        createdAt: '2025-02-10T11:00:00Z',
      },
    ],
  },
  {
    id: 'org-randevu-group',
    name: 'Randevu Hospitality Group',
    industry: 'Restoran və Qida Saytı · Kafe və Qəhvəxana',
    categoryId: 'restoran-ve-qida-sayti',
    subCategoryId: 'kafe-ve-qehvexana',
    plan: 'growth',
    city: 'Bakı',
    description: 'Şəhər mərkəzində restoran, kafe və pizza çatdırılma brendləri.',
    createdAt: '2025-02-01T10:00:00Z',
    websites: [
      {
        id: 'site-randevu-cafe',
        organizationId: 'org-randevu-group',
        name: 'randevucafe.az',
        domain: 'https://randevucafe.az',
        themeId: 'randevu-cafe',
        status: 'published',
        categoryId: 'restoran-ve-qida-sayti',
        subCategoryId: 'kafe-ve-qehvexana',
        createdAt: '2025-02-01T10:30:00Z',
      },
      {
        id: 'site-pizzamania',
        organizationId: 'org-randevu-group',
        name: 'pizzamania.az',
        domain: 'https://pizzamania.az',
        themeId: 'pizzamania',
        status: 'draft',
        categoryId: 'restoran-ve-qida-sayti',
        subCategoryId: 'fast-food',
        createdAt: '2025-03-04T14:00:00Z',
      },
    ],
  },
];

const TENANTS_STORAGE_KEY = 'web-onlive-tenants-v1';

interface PersistedTenants {
  organizations: OrganizationTenant[];
  activeOrganizationId: string;
  activeWebsiteId: string;
}

function loadPersistedTenants(): PersistedTenants {
  const fallback: PersistedTenants = {
    organizations: SEED_ORGANIZATIONS,
    activeOrganizationId: SEED_ORGANIZATIONS[0].id,
    activeWebsiteId: SEED_ORGANIZATIONS[0].websites[0].id,
  };
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(TENANTS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedTenants>;
    if (!Array.isArray(parsed.organizations) || parsed.organizations.length === 0) {
      return fallback;
    }
    const orgs: OrganizationTenant[] = parsed.organizations.map((org) => ({
      ...org,
      categoryId: org.categoryId || DEFAULT_CATEGORY_ID,
      subCategoryId: org.subCategoryId || DEFAULT_SUBCATEGORY_ID,
      websites: Array.isArray(org.websites) ? org.websites : [],
    }));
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
  id: 'usr-elvin-01',
  fullName: 'Elvin Məmmədov',
  email: 'elvin@webonlive.az',
  title: 'Baş İcraçı Direktor',
  role: 'SuperAdmin',
  customPermissions: [],
};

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
  getActiveOrganization: () => OrganizationTenant;
  getActiveWebsite: () => WebsiteTenant;
}

const initialTenants = loadPersistedTenants();

export const useAuthStore = create<AuthTenantState>((set, get) => ({
  isAuthenticated: false,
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
  organizations: initialTenants.organizations,
  activeOrganizationId: initialTenants.activeOrganizationId,
  activeWebsiteId: initialTenants.activeWebsiteId,
  featureFlags: {},

  setSaasContext: (ctx) =>
    set((state) => ({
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
    })),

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

      return {
        isAuthenticated: true,
        sessionToken: token,
        authDatabaseDriver: databaseDriver ?? state.authDatabaseDriver,
        user: {
          id: authUser.id,
          fullName: authUser.fullName,
          email: authUser.email,
          title: authUser.title,
          role: authUser.role,
          customPermissions: [],
        },
        organizations,
        activeOrganizationId,
        activeWebsiteId,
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

  logout: () =>
    set({
      isAuthenticated: false,
      sessionToken: null,
      tenantId: null,
      tenantName: null,
      tenantRoleName: null,
      permissionsVersion: 1,
      twoFactorEnabled: false,
      effectivePermissions: [],
      deniedOverrideCodes: [],
      subscription: null,
    }),

  setRole: (role) =>
    set((state) => ({
      user: { ...state.user, role },
    })),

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
    if (state.organizations.length <= 1) return false;
    const remaining = state.organizations.filter((o) => o.id !== organizationId);
    const nextActiveOrg =
      state.activeOrganizationId === organizationId
        ? remaining[0]
        : remaining.find((o) => o.id === state.activeOrganizationId) ?? remaining[0];
    const nextActiveSiteId =
      state.activeOrganizationId === organizationId
        ? nextActiveOrg.websites[0]?.id ?? ''
        : state.activeWebsiteId;
    savePersistedTenants({
      organizations: remaining,
      activeOrganizationId: nextActiveOrg.id,
      activeWebsiteId: nextActiveSiteId,
    });
    set({
      organizations: remaining,
      activeOrganizationId: nextActiveOrg.id,
      activeWebsiteId: nextActiveSiteId,
    });
    return true;
  },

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
          ? activeOrg.websites[0]?.id ?? ''
          : state.activeWebsiteId;
      savePersistedTenants({
        organizations,
        activeOrganizationId: activeOrg.id,
        activeWebsiteId,
      });
      return { organizations, activeWebsiteId };
    }),

  getActiveOrganization: () => {
    const state = get();
    return (
      state.organizations.find((o) => o.id === state.activeOrganizationId) ??
      state.organizations[0]
    );
  },

  getActiveWebsite: () => {
    const state = get();
    const org = state.getActiveOrganization();
    return (
      org.websites.find((w) => w.id === state.activeWebsiteId) ??
      org.websites[0] ?? {
        id: '',
        organizationId: org.id,
        name: 'Sayt əlavə edilməyib',
        domain: '',
        themeId: 'modern',
        status: 'draft',
        categoryId: org.categoryId,
        subCategoryId: org.subCategoryId,
      }
    );
  },
}));

