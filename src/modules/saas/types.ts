export type SubscriptionStatus =
  | 'TRIAL'
  | 'ACTIVE'
  | 'GRACE'
  | 'READ_ONLY'
  | 'SUSPENDED';

export type DurationUnit = 'DAY' | 'MONTH' | 'YEAR' | 'UNLIMITED';

export interface TenantUsageSummary {
  organizations: number;
  websites: number;
  users: number;
  storageMb: number;
}

export interface SubscriptionSummaryDto {
  id: string;
  planId: string;
  planCode: string;
  planName: string;
  price: number;
  currency: string;
  durationUnit: DurationUnit | string;
  durationValue: number;
  status: SubscriptionStatus;
  readOnly: boolean;
  startsAt: string;
  trialEndsAt: string | null;
  endsAt: string | null;
  graceEndsAt: string | null;
  daysRemaining: number | null;
  graceDaysRemaining: number | null;
  suspendReason: string | null;
  limits: {
    maxOrganizations: number;
    maxWebsites: number;
    maxUsers: number;
    maxStorageMb: number;
  };
  usage: TenantUsageSummary;
}

export interface PermissionCatalogItem {
  id: string;
  moduleKey: string;
  moduleLabel: string;
  screenKey: string;
  screenLabel: string;
  actionKey: string;
  actionLabel: string;
  code: string;
  isCustom: boolean;
  isActive?: boolean;
  sortOrder: number;
  description?: string;
}

export interface PlanDto {
  id: string;
  code: string;
  name: string;
  description: string;
  price: number;
  currency: 'AZN' | 'USD' | 'EUR' | string;
  durationUnit: DurationUnit | string;
  durationValue: number;
  trialDays: number;
  maxOrganizations: number;
  maxWebsites: number;
  maxUsers: number;
  maxStorageMb: number;
  isActive: boolean;
  isSystem: boolean;
  activeSubscriptions: number;
  permissionIds: string[];
  permissionCodes: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TenantOverviewItem {
  id: string;
  name: string;
  slug: string;
  status: string;
  permissionsVersion: number;
  overrideCount: number;
  roleCount: number;
  admin: {
    id: string;
    fullName: string;
    email: string;
    isActive: boolean;
    lastLoginAt: string | null;
  } | null;
  subscription: {
    id: string;
    planId: string;
    planCode: string;
    planName: string;
    status: SubscriptionStatus | string;
    readOnly: boolean;
    startsAt: string;
    endsAt: string | null;
    trialEndsAt: string | null;
    graceEndsAt: string | null;
    daysRemaining: number | null;
    limits: {
      maxOrganizations: number;
      maxWebsites: number;
      maxUsers: number;
      maxStorageMb: number;
    };
  } | null;
  usage: TenantUsageSummary;
  createdAt: string;
}

export interface TenantOverrideItem {
  id: string;
  permissionId: string;
  code: string;
  moduleLabel: string;
  screenLabel: string;
  actionLabel: string;
  effect: string;
  reason: string;
  createdAt: string;
}

export interface TenantDetailDto {
  id: string;
  name: string;
  slug: string;
  status: string;
  permissionsVersion: number;
  createdAt: string;
  usage: TenantUsageSummary;
  currentSubscription: {
    id: string;
    planId: string;
    planCode: string;
    planName: string;
    status: SubscriptionStatus | string;
    readOnly: boolean;
    startsAt: string;
    endsAt: string | null;
    trialEndsAt: string | null;
    graceEndsAt: string | null;
    daysRemaining: number | null;
    graceDaysRemaining: number | null;
    suspendReason: string | null;
    limits: {
      maxOrganizations: number;
      maxWebsites: number;
      maxUsers: number;
      maxStorageMb: number;
    };
    planPermissionIds: string[];
    planPermissionCodes: string[];
  } | null;
  subscriptionHistory: Array<{
    id: string;
    planName: string;
    status: string;
    isCurrent: boolean;
    startsAt: string;
    endsAt: string | null;
    suspendReason: string | null;
    createdAt: string;
  }>;
  overrides: TenantOverrideItem[];
  organizations: Array<{
    id: string;
    name: string;
    city: string;
    websiteCount: number;
  }>;
  users: Array<{
    id: string;
    fullName: string;
    email: string;
    role: string;
    title: string;
    isActive: boolean;
    lastLoginAt: string | null;
    createdAt: string;
    tenantRole: { id: string; name: string } | null;
  }>;
  roles: Array<{
    id: string;
    name: string;
    isActive: boolean;
    userCount: number;
    permissionCount: number;
  }>;
}

export interface TenantRoleDto {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  isSystem: boolean;
  userCount: number;
  permissionIds: string[];
  permissionCodes: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TenantUserDto {
  id: string;
  fullName: string;
  email: string;
  role: string;
  title: string;
  tenantRoleId: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  tenantRole: { id: string; name: string } | null;
}

export interface AuditLogItem {
  id: string;
  tenantId: string | null;
  tenantName: string | null;
  actorUserId: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
  createdAt: string;
}

export interface NotificationItemDto {
  id: string;
  tenantId: string | null;
  type: string;
  title: string;
  message: string;
  channel: string;
  emailStatus: string;
  readAt: string | null;
  createdAt: string;
}

export interface TwoFactorStatusDto {
  enabled: boolean;
  verifiedAt: string | null;
  remainingRecoveryCodes: number;
}

export interface ActiveSessionDto {
  id: string;
  twoFactorVerified: boolean;
  ipAddress: string | null;
  userAgent: string | null;
  isCurrent: boolean;
  expiresAt: string;
  createdAt: string;
}
