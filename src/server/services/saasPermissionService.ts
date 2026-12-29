import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { ensureSaasCatalogAndPlansSeeded } from '../db/saasCatalogSeed';
import { HttpApiError } from '../security/middleware';
import { hashSessionToken, parseRequestSessionTokens } from '../security/authCrypto';
import {
  checkPlanLimit,
  computeEffectivePermissions,
  evaluateSubscriptionLifecycle,
  hasEffectivePermission,
  isMutatingPermissionCode,
  type PlanLimitCheckResult,
  type SubscriptionStatus,
} from './saasRules';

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
  durationUnit: string;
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

export interface AuthSessionContext {
  sessionId: string;
  userId: string;
  fullName: string;
  email: string;
  role: string;
  title: string;
  tenantId: string | null;
  tenantName: string | null;
  tenantRoleId: string | null;
  tenantRoleName: string | null;
  organizationId: string;
  websiteId: string;
  permissionsVersion: number;
  twoFactorEnabled: boolean;
  effectivePermissions: string[];
  planPermissions: string[];
  deniedOverrideCodes: string[];
  subscription: SubscriptionSummaryDto | null;
}

export async function getTenantUsage(tenantId: string): Promise<TenantUsageSummary> {
  const orgs = await prisma.organization.findMany({
    where: { tenantId },
    select: { id: true },
  });
  const orgIds = orgs.map((o) => o.id);

  const [websitesCount, usersCount, assetAgg, mediaAgg] = await Promise.all([
    orgIds.length > 0
      ? prisma.website.count({ where: { organizationId: { in: orgIds } } })
      : Promise.resolve(0),
    prisma.userAccount.count({
      where: {
        tenantId,
        role: { not: 'Admin' },
      },
    }),
    orgIds.length > 0
      ? prisma.assetRecord.aggregate({
          where: { tenantId: { in: orgIds } },
          _sum: { sizeBytes: true },
        })
      : Promise.resolve({ _sum: { sizeBytes: 0 } }),
    orgIds.length > 0
      ? prisma.mediaLibraryItem.aggregate({
          where: { tenantId: { in: orgIds } },
          _sum: { sizeBytes: true },
        })
      : Promise.resolve({ _sum: { sizeBytes: 0 } }),
  ]);

  const totalBytes =
    Number(assetAgg._sum.sizeBytes ?? 0) + Number(mediaAgg._sum.sizeBytes ?? 0);
  const storageMb = Math.round((totalBytes / (1024 * 1024)) * 100) / 100;

  return {
    organizations: orgs.length,
    websites: websitesCount,
    users: usersCount,
    storageMb,
  };
}

export async function bumpTenantPermissionsVersion(tenantId: string): Promise<void> {
  await prisma.tenant.update({
    where: { id: tenantId },
    data: { permissionsVersion: { increment: 1 } },
  });
}

export async function bumpPermissionsVersionForPlan(planId: string): Promise<void> {
  const subs = await prisma.adminSubscription.findMany({
    where: { planId, isCurrent: true },
    select: { tenantId: true },
  });
  const tenantIds = Array.from(new Set(subs.map((s) => s.tenantId)));
  if (tenantIds.length === 0) return;

  await prisma.tenant.updateMany({
    where: { id: { in: tenantIds } },
    data: { permissionsVersion: { increment: 1 } },
  });
}

export async function resolveAuthSessionContext(
  rawToken: string | null
): Promise<AuthSessionContext | null> {
  if (!rawToken) return null;
  await bootstrapDatabase();
  await ensureSaasCatalogAndPlansSeeded();

  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const session = await prisma.authSession.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          tenant: true,
          tenantRole: {
            include: {
              permissions: {
                include: { permission: true },
              },
            },
          },
          twoFactor: true,
        },
      },
    },
  });

  if (
    !session ||
    session.revokedAt ||
    session.expiresAt <= now ||
    !session.user ||
    !session.user.isActive
  ) {
    return null;
  }

  const user = session.user;
  const twoFactorEnabled = Boolean(user.twoFactor?.enabled);

  if (user.role === 'SuperAdmin') {
    return {
      sessionId: session.id,
      userId: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      title: user.title,
      tenantId: null,
      tenantName: null,
      tenantRoleId: null,
      tenantRoleName: null,
      organizationId: user.organizationId,
      websiteId: user.websiteId,
      permissionsVersion: 1,
      twoFactorEnabled,
      effectivePermissions: ['*'],
      planPermissions: ['*'],
      deniedOverrideCodes: [],
      subscription: null,
    };
  }

  // Strictly derive tenantId from DB user record (never client headers)
  const tenantId = user.tenantId;
  let tenantName: string | null = user.tenant?.name ?? null;
  let permissionsVersion = user.tenant?.permissionsVersion ?? 1;
  let planCodes: string[] = [];
  let denyCodes: string[] = [];
  let subscriptionDto: SubscriptionSummaryDto | null = null;

  if (tenantId) {
    const [sub, overrides, usage] = await Promise.all([
      prisma.adminSubscription.findFirst({
        where: { tenantId, isCurrent: true },
        orderBy: { createdAt: 'desc' },
        include: {
          plan: {
            include: {
              permissions: {
                include: { permission: true },
              },
            },
          },
        },
      }),
      prisma.adminPermissionOverride.findMany({
        where: { tenantId, effect: 'DENY' },
        include: { permission: true },
      }),
      getTenantUsage(tenantId),
    ]);

    denyCodes = overrides
      .filter((o) => o.permission.isActive)
      .map((o) => o.permission.code);

    if (sub) {
      const lifecycle = evaluateSubscriptionLifecycle(sub, now);

      // Persist transitioned status silently when lifecycle moved to GRACE or READ_ONLY
      if (
        sub.status !== 'SUSPENDED' &&
        (lifecycle.status === 'GRACE' || lifecycle.status === 'READ_ONLY') &&
        sub.status !== lifecycle.status
      ) {
        await prisma.adminSubscription
          .update({
            where: { id: sub.id },
            data: {
              status: lifecycle.status,
              graceEndsAt: lifecycle.graceEndsAt,
            },
          })
          .catch(() => {});
      }

      const tenantSuspended = user.tenant?.status === 'SUSPENDED';
      const effectiveStatus: SubscriptionStatus = tenantSuspended
        ? 'SUSPENDED'
        : lifecycle.status;
      const isReadOnly = tenantSuspended || lifecycle.readOnly;

      planCodes = sub.plan.permissions
        .filter((pp) => pp.permission.isActive)
        .map((pp) => pp.permission.code);

      subscriptionDto = {
        id: sub.id,
        planId: sub.plan.id,
        planCode: sub.plan.code,
        planName: sub.plan.name,
        price: sub.plan.price,
        currency: sub.plan.currency,
        durationUnit: sub.plan.durationUnit,
        durationValue: sub.plan.durationValue,
        status: effectiveStatus,
        readOnly: isReadOnly,
        startsAt: sub.startsAt.toISOString(),
        trialEndsAt: sub.trialEndsAt ? sub.trialEndsAt.toISOString() : null,
        endsAt: sub.endsAt ? sub.endsAt.toISOString() : null,
        graceEndsAt: lifecycle.graceEndsAt ? lifecycle.graceEndsAt.toISOString() : null,
        daysRemaining: lifecycle.daysRemaining,
        graceDaysRemaining: lifecycle.graceDaysRemaining,
        suspendReason: sub.suspendReason,
        limits: {
          maxOrganizations: sub.plan.maxOrganizations,
          maxWebsites: sub.plan.maxWebsites,
          maxUsers: sub.plan.maxUsers,
          maxStorageMb: sub.plan.maxStorageMb,
        },
        usage,
      };
    }
  }

  const roleCodes =
    user.tenantRole && user.tenantRole.isActive
      ? user.tenantRole.permissions
          .filter((rp) => rp.permission.isActive)
          .map((rp) => rp.permission.code)
      : [];

  const effectivePermissions = computeEffectivePermissions({
    role: user.role,
    planCodes,
    overrideDenyCodes: denyCodes,
    roleCodes,
  });

  return {
    sessionId: session.id,
    userId: user.id,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    title: user.title,
    tenantId,
    tenantName,
    tenantRoleId: user.tenantRoleId,
    tenantRoleName: user.tenantRole?.name ?? null,
    organizationId: user.organizationId,
    websiteId: user.websiteId,
    permissionsVersion,
    twoFactorEnabled,
    effectivePermissions,
    planPermissions: Array.from(new Set(planCodes)).sort(),
    deniedOverrideCodes: Array.from(new Set(denyCodes)).sort(),
    subscription: subscriptionDto,
  };
}

export type AuthedRequest = Request & { authSession?: AuthSessionContext };

export function getAuthSession(req: Request): AuthSessionContext {
  const ctx = (req as AuthedRequest).authSession;
  if (!ctx) {
    throw new HttpApiError(
      401,
      'UNAUTHORIZED',
      'Giriş tələb olunur. Zəhmət olmasa hesaba daxil olun.'
    );
  }
  return ctx;
}

export async function requireAuthSession(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const candidateTokens = parseRequestSessionTokens({
      authorization: req.header('authorization'),
      cookie: req.header('cookie'),
    });
    let ctx: AuthSessionContext | null = null;
    for (const candidate of candidateTokens) {
      const found = await resolveAuthSessionContext(candidate);
      if (found) {
        ctx = found;
        break;
      }
    }
    if (!ctx) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Sessiya etibarsızdır və ya vaxtı bitib. Yenidən daxil olun.',
      });
      return;
    }
    (req as AuthedRequest).authSession = ctx;
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireSuperAdminSession(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireAuthSession(req, res, (err) => {
    if (err) {
      next(err);
      return;
    }
    const ctx = (req as AuthedRequest).authSession;
    if (!ctx || ctx.role !== 'SuperAdmin') {
      res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Bu əməliyyat yalnız SuperAdmin üçün icazəlidir.',
      });
      return;
    }
    next();
  });
}

export function requireTenantMember(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const ctx = (req as AuthedRequest).authSession;
  if (!ctx) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Giriş tələb olunur.' });
    return;
  }
  if (ctx.role !== 'SuperAdmin' && !ctx.tenantId) {
    res.status(403).json({
      error: 'TENANT_REQUIRED',
      message: 'Hesabınız heç bir təşkilat (tenant) ilə əlaqələndirilməyib.',
    });
    return;
  }
  next();
}

export function requireWritableSubscription(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const ctx = (req as AuthedRequest).authSession;
  if (!ctx) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Giriş tələb olunur.' });
    return;
  }
  if (ctx.role === 'SuperAdmin') {
    next();
    return;
  }
  if (!ctx.subscription) {
    res.status(403).json({
      error: 'NO_ACTIVE_SUBSCRIPTION',
      message: 'Aktiv abunəlik planınız yoxdur.',
    });
    return;
  }
  if (ctx.subscription.status === 'SUSPENDED') {
    res.status(403).json({
      error: 'SUBSCRIPTION_SUSPENDED',
      message: 'Abunəliyiniz dayandırılıb. Zəhmət olmasa SuperAdmin ilə əlaqə saxlayın.',
    });
    return;
  }
  if (ctx.subscription.readOnly) {
    res.status(403).json({
      error: 'SUBSCRIPTION_READ_ONLY',
      message:
        'Abunəlik və 7 günlük güzəşt müddəti bitdiyi üçün hesab yalnız oxuma rejimindədir. Məlumatlarınız qorunur, lakin dəyişiklik edilə bilmir.',
    });
    return;
  }
  next();
}

export function requireSaasPermission(permissionCode: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ctx = (req as AuthedRequest).authSession;
    if (!ctx) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Giriş tələb olunur.' });
      return;
    }
    if (ctx.role === 'SuperAdmin') {
      next();
      return;
    }
    if (isMutatingPermissionCode(permissionCode) && ctx.subscription?.readOnly) {
      res.status(403).json({
        error:
          ctx.subscription.status === 'SUSPENDED'
            ? 'SUBSCRIPTION_SUSPENDED'
            : 'SUBSCRIPTION_READ_ONLY',
        message:
          'Hesab yalnız oxuma rejimindədir. Məlumatlarınız saxlanılır, lakin yeni qeyd və dəyişiklik bloklanıb.',
      });
      return;
    }
    if (!hasEffectivePermission(ctx.effectivePermissions, permissionCode)) {
      res.status(403).json({
        error: 'PERMISSION_DENIED',
        message: 'Bu əməliyyat üçün plan və ya vəzifə icazəniz kifayət deyil.',
        requiredPermission: permissionCode,
      });
      return;
    }
    next();
  };
}

export async function assertTenantLimit(
  tenantId: string,
  resource: PlanLimitCheckResult['resource'],
  delta = 1
): Promise<void> {
  const sub = await prisma.adminSubscription.findFirst({
    where: { tenantId, isCurrent: true },
    orderBy: { createdAt: 'desc' },
    include: { plan: true },
  });
  if (!sub) {
    throw new HttpApiError(403, 'NO_ACTIVE_SUBSCRIPTION', 'Aktiv abunəlik planı tapılmadı.');
  }

  const usage = await getTenantUsage(tenantId);
  const maxMap: Record<PlanLimitCheckResult['resource'], number> = {
    organizations: sub.plan.maxOrganizations,
    websites: sub.plan.maxWebsites,
    users: sub.plan.maxUsers,
    storageMb: sub.plan.maxStorageMb,
  };

  const check = checkPlanLimit(resource, usage[resource], maxMap[resource], delta);
  if (!check.allowed) {
    throw new HttpApiError(403, 'PLAN_LIMIT_REACHED', check.message);
  }
}
