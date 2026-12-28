export type DurationUnit = 'DAY' | 'MONTH' | 'YEAR' | 'UNLIMITED';
export type SubscriptionStatus =
  | 'TRIAL'
  | 'ACTIVE'
  | 'GRACE'
  | 'READ_ONLY'
  | 'SUSPENDED';

export type ExpirationAlertType =
  | 'SUBSCRIPTION_EXPIRING_7D'
  | 'SUBSCRIPTION_EXPIRING_3D'
  | 'SUBSCRIPTION_EXPIRING_1D'
  | 'SUBSCRIPTION_GRACE'
  | 'SUBSCRIPTION_READ_ONLY';

export const GRACE_PERIOD_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export const READ_ONLY_ALLOWED_ACTIONS = new Set([
  'view',
  'export',
  'print',
]);

const SENSITIVE_AUDIT_KEYS = new Set([
  'password',
  'passwordhash',
  'newpassword',
  'currentpassword',
  'secret',
  'encryptedsecret',
  'token',
  'tokenhash',
  'challengetoken',
  'apikey',
  'recoverycode',
  'recoverycodes',
  'codehash',
  'totpcode',
  'otp',
]);

/**
 * Computes effective permission codes for a user strictly following:
 * - SuperAdmin: ['*']
 * - Admin:      Active Plan \ Admin DENY Overrides
 * - User:       (Active Plan \ Admin DENY Overrides) ∩ TenantRole Permissions
 */
export function computeEffectivePermissions(input: {
  role: string;
  planCodes: Iterable<string>;
  overrideDenyCodes: Iterable<string>;
  roleCodes: Iterable<string>;
}): string[] {
  if (input.role === 'SuperAdmin') {
    return ['*'];
  }

  const denySet = new Set(input.overrideDenyCodes);
  const allowedByAdmin = new Set<string>();
  for (const code of input.planCodes) {
    if (!denySet.has(code)) {
      allowedByAdmin.add(code);
    }
  }

  if (input.role === 'Admin') {
    return Array.from(allowedByAdmin).sort();
  }

  const effective = new Set<string>();
  for (const code of input.roleCodes) {
    if (allowedByAdmin.has(code)) {
      effective.add(code);
    }
  }
  return Array.from(effective).sort();
}

export function extractActionKey(permissionCode: string): string {
  const parts = permissionCode.split(':');
  if (parts.length >= 4 && parts[2] === 'custom') {
    return `custom:${parts.slice(3).join(':')}`;
  }
  return parts[parts.length - 1] || '';
}

export function isMutatingPermissionCode(permissionCode: string): boolean {
  const action = extractActionKey(permissionCode).toLowerCase();
  return !READ_ONLY_ALLOWED_ACTIONS.has(action);
}

export function hasEffectivePermission(
  effectiveCodes: Iterable<string>,
  requiredCode: string
): boolean {
  const set = effectiveCodes instanceof Set ? effectiveCodes : new Set(effectiveCodes);
  if (set.has('*')) return true;
  return set.has(requiredCode);
}

export function computeSubscriptionEndDate(
  startsAt: Date,
  durationUnit: DurationUnit,
  durationValue: number
): Date | null {
  if (durationUnit === 'UNLIMITED') return null;
  const safeVal = Math.max(1, Math.floor(durationValue));
  const end = new Date(startsAt.getTime());

  if (durationUnit === 'DAY') {
    end.setUTCDate(end.getUTCDate() + safeVal);
  } else if (durationUnit === 'MONTH') {
    end.setUTCMonth(end.getUTCMonth() + safeVal);
  } else if (durationUnit === 'YEAR') {
    end.setUTCFullYear(end.getUTCFullYear() + safeVal);
  }
  return end;
}

export function computeTrialEndDate(startsAt: Date, trialDays: number): Date | null {
  const safeDays = Math.max(0, Math.floor(trialDays));
  if (safeDays === 0) return null;
  return new Date(startsAt.getTime() + safeDays * DAY_MS);
}

export function extendEndDate(
  currentEndsAt: Date | null,
  unit: Exclude<DurationUnit, 'UNLIMITED'>,
  value: number,
  now: Date = new Date()
): Date {
  const base =
    currentEndsAt && currentEndsAt.getTime() > now.getTime()
      ? new Date(currentEndsAt.getTime())
      : new Date(now.getTime());
  const next = computeSubscriptionEndDate(base, unit, value);
  return next ?? base;
}

export interface EvaluatedSubscriptionLifecycle {
  status: SubscriptionStatus;
  readOnly: boolean;
  daysRemaining: number | null;
  graceDaysRemaining: number | null;
  graceEndsAt: Date | null;
  alertType: ExpirationAlertType | null;
}

/**
 * Evaluates subscription status and determines whether an expiration notification
 * (7, 3, or 1 day remaining, GRACE, or READ_ONLY) should be triggered.
 */
export function evaluateSubscriptionLifecycle(
  input: {
    status: string;
    endsAt: Date | null;
    trialEndsAt: Date | null;
    suspendedAt: Date | null;
  },
  now: Date = new Date()
): EvaluatedSubscriptionLifecycle {
  if (input.status === 'SUSPENDED' || input.suspendedAt) {
    return {
      status: 'SUSPENDED',
      readOnly: true,
      daysRemaining: null,
      graceDaysRemaining: null,
      graceEndsAt: null,
      alertType: null,
    };
  }

  const effectiveEnd = input.endsAt;
  if (!effectiveEnd) {
    const isTrial =
      input.trialEndsAt !== null && input.trialEndsAt.getTime() > now.getTime();
    return {
      status: isTrial ? 'TRIAL' : 'ACTIVE',
      readOnly: false,
      daysRemaining: null,
      graceDaysRemaining: null,
      graceEndsAt: null,
      alertType: null,
    };
  }

  const graceEndsAt = new Date(effectiveEnd.getTime() + GRACE_PERIOD_DAYS * DAY_MS);
  const diffMs = effectiveEnd.getTime() - now.getTime();

  if (diffMs > 0) {
    const daysRemaining = Math.ceil(diffMs / DAY_MS);
    const isTrial =
      input.trialEndsAt !== null && input.trialEndsAt.getTime() > now.getTime();
    let alertType: ExpirationAlertType | null = null;
    if (daysRemaining <= 1) alertType = 'SUBSCRIPTION_EXPIRING_1D';
    else if (daysRemaining <= 3) alertType = 'SUBSCRIPTION_EXPIRING_3D';
    else if (daysRemaining <= 7) alertType = 'SUBSCRIPTION_EXPIRING_7D';

    return {
      status: isTrial ? 'TRIAL' : 'ACTIVE',
      readOnly: false,
      daysRemaining,
      graceDaysRemaining: null,
      graceEndsAt,
      alertType,
    };
  }

  const graceDiffMs = graceEndsAt.getTime() - now.getTime();
  if (graceDiffMs > 0) {
    return {
      status: 'GRACE',
      readOnly: false,
      daysRemaining: 0,
      graceDaysRemaining: Math.ceil(graceDiffMs / DAY_MS),
      graceEndsAt,
      alertType: 'SUBSCRIPTION_GRACE',
    };
  }

  return {
    status: 'READ_ONLY',
    readOnly: true,
    daysRemaining: 0,
    graceDaysRemaining: 0,
    graceEndsAt,
    alertType: 'SUBSCRIPTION_READ_ONLY',
  };
}

export interface PlanLimitCheckResult {
  allowed: boolean;
  code: 'OK' | 'PLAN_LIMIT_REACHED';
  resource: 'organizations' | 'websites' | 'users' | 'storageMb';
  current: number;
  max: number;
  message: string;
}

const RESOURCE_LABELS: Record<PlanLimitCheckResult['resource'], string> = {
  organizations: 'müəssisə',
  websites: 'sayt',
  users: 'istifadəçi',
  storageMb: 'yaddaş (MB)',
};

/**
 * Checks whether creating a new record is allowed under current plan limits.
 * On plan downgrade, existing records exceeding `max` remain intact, while new
 * additions are blocked because `current + delta > max`.
 */
export function checkPlanLimit(
  resource: PlanLimitCheckResult['resource'],
  current: number,
  max: number,
  delta = 1
): PlanLimitCheckResult {
  const safeCurrent = Math.max(0, current);

  // Negative max (-1) means unlimited
  if (max < 0) {
    return {
      allowed: true,
      code: 'OK',
      resource,
      current: safeCurrent,
      max: -1,
      message: 'OK',
    };
  }

  const safeMax = Math.max(0, max);
  const nextTotal = safeCurrent + Math.max(0, delta);

  if (nextTotal > safeMax) {
    const label = RESOURCE_LABELS[resource];
    return {
      allowed: false,
      code: 'PLAN_LIMIT_REACHED',
      resource,
      current: safeCurrent,
      max: safeMax,
      message:
        safeMax === 0
          ? `Bu abunəlik planında ${label} yaratmağa icazə verilmir (limit: 0).`
          : `Plan üzrə maksimum ${label} limitinə çatmısınız (${safeCurrent} / ${safeMax}). Yeni qeyd əlavə etmək üçün planı yeniləyin.`,
    };
  }

  return {
    allowed: true,
    code: 'OK',
    resource,
    current: safeCurrent,
    max: safeMax,
    message: 'OK',
  };
}

export function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => sanitizeAuditValue(item, depth + 1));
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_AUDIT_KEYS.has(k.toLowerCase())) {
        clean[k] = '[REDACTED]';
      } else {
        clean[k] = sanitizeAuditValue(v, depth + 1);
      }
    }
    return clean;
  }
  if (typeof value === 'string' && value.length > 2000) {
    return `${value.slice(0, 2000)}…`;
  }
  return value;
}

export function sanitizeAuditJson(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  try {
    return JSON.stringify(sanitizeAuditValue(value));
  } catch {
    return null;
  }
}
