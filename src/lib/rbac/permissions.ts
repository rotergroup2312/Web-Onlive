import {
  PLAN_HIERARCHY,
  ROLE_PERMISSIONS,
  type Permission,
  type PlanTier,
  type Role,
} from './types';

export function hasPermission(
  role: Role,
  required: Permission | Permission[],
  customPermissions: Permission[] = []
): boolean {
  const granted = new Set<string>([...(ROLE_PERMISSIONS[role] ?? []), ...customPermissions]);
  if (granted.has('*')) return true;

  const list = Array.isArray(required) ? required : [required];
  if (list.length === 0) return true;

  return list.every((req) => {
    if (granted.has(req)) return true;
    const [scope, action] = req.split(':');
    if (scope && granted.has(`${scope}:*`)) return true;
    if (action && granted.has(`*:${action}`)) return true;
    return false;
  });
}

export function hasAnyPermission(
  role: Role,
  required: Permission[],
  customPermissions: Permission[] = []
): boolean {
  if (required.length === 0) return true;
  return required.some((perm) => hasPermission(role, perm, customPermissions));
}

export function isPlanSufficient(activePlan: PlanTier, requiredPlan?: PlanTier): boolean {
  if (!requiredPlan) return true;
  return PLAN_HIERARCHY[activePlan] >= PLAN_HIERARCHY[requiredPlan];
}
