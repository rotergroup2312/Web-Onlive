import type { ReactNode } from 'react';
import { useAuthStore } from '../store/useAuthStore';
import { hasPermission, isPlanSufficient } from './permissions';
import type { Permission, PlanTier } from './types';

export function usePermission() {
  const user = useAuthStore((s) => s.user);
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());

  const can = (permission: Permission | Permission[]): boolean =>
    hasPermission(user.role, permission, user.customPermissions);

  const hasPlan = (planRequired?: PlanTier): boolean =>
    isPlanSufficient(activeOrg.plan, planRequired);

  return {
    role: user.role,
    plan: activeOrg.plan,
    can,
    hasPlan,
  };
}

interface CanProps {
  permission: Permission | Permission[];
  fallback?: ReactNode;
  children: ReactNode;
}

export function Can({ permission, fallback = null, children }: CanProps) {
  const { can } = usePermission();
  return can(permission) ? <>{children}</> : <>{fallback}</>;
}
