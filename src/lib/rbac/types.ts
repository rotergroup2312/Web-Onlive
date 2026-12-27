export type Role = 'SuperAdmin' | 'Admin' | 'Manager' | 'Employee' | 'User';

export type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'manage';

export type PlanTier = 'starter' | 'growth' | 'pro' | 'enterprise';

/**
 * Permission string format:
 * - '*' (full wildcard)
 * - 'module:action' (e.g. 'customers:view', 'orders:create')
 * - 'group:*' (e.g. 'crm:*')
 * - 'view' | 'create' | 'edit' | 'delete' | 'manage' (generic action)
 */
export type Permission = string;

export const ROLE_HIERARCHY: Record<Role, number> = {
  User: 1,
  Employee: 2,
  Manager: 3,
  Admin: 4,
  SuperAdmin: 5,
};

export const PLAN_HIERARCHY: Record<PlanTier, number> = {
  starter: 1,
  growth: 2,
  pro: 3,
  enterprise: 4,
};

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  SuperAdmin: ['*'],
  Admin: [
    'dashboard:*',
    'analytics:*',
    'billing:*',
    'settings:*',
    'site:*',
    'erp:*',
    'crm:*',
    'smm:*',
    'sales:*',
    'view',
    'create',
    'edit',
    'delete',
    'manage',
  ],
  Manager: [
    'dashboard:view',
    'analytics:view',
    'settings:view',
    'site:view',
    'site:edit',
    'erp:view',
    'erp:create',
    'erp:edit',
    'crm:view',
    'crm:create',
    'crm:edit',
    'crm:delete',
    'smm:view',
    'smm:create',
    'smm:edit',
    'sales:view',
    'sales:create',
    'sales:edit',
    'view',
    'create',
    'edit',
  ],
  Employee: [
    'dashboard:view',
    'erp:view',
    'erp:create',
    'crm:view',
    'crm:create',
    'crm:edit',
    'sales:view',
    'sales:create',
    'smm:view',
    'view',
    'create',
  ],
  User: ['dashboard:view', 'sales:view', 'view'],
};
