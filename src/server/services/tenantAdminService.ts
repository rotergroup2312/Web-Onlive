import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { ensureSaasCatalogAndPlansSeeded } from '../db/saasCatalogSeed';
import { HttpApiError } from '../security/middleware';
import { hashPassword } from '../security/authCrypto';
import { writeAuditLog } from './auditService';
import {
  bumpTenantPermissionsVersion,
  getTenantUsage,
  type AuthSessionContext,
} from './saasPermissionService';
import {
  computeSubscriptionEndDate,
  computeTrialEndDate,
  evaluateSubscriptionLifecycle,
  extendEndDate,
  type DurationUnit,
} from './saasRules';
import { dispatchNotification } from './notificationService';

export const permissionCreateSchema = z.object({
  moduleKey: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]+$/, 'Modul açarı yalnız kiçik hərf, rəqəm və "_" ola bilər.'),
  moduleLabel: z.string().trim().min(2).max(120),
  screenKey: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]+$/, 'Ekran açarı yalnız kiçik hərf, rəqəm və "_" ola bilər.'),
  screenLabel: z.string().trim().min(2).max(120),
  actionKey: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^(custom:)?[a-z0-9_]+$/, 'Funksiya açarı yanlışdır.'),
  actionLabel: z.string().trim().min(2).max(120),
  isCustom: z.boolean().optional().default(false),
  description: z.string().trim().max(400).optional().default(''),
  sortOrder: z.number().int().min(0).max(100000).optional().default(500),
});

export const createTenantAdminSchema = z.object({
  tenantName: z.string().trim().min(2, 'Təşkilat adı ən azı 2 simvol olmalıdır.').max(140),
  adminFullName: z.string().trim().min(3, 'Ad və soyad ən azı 3 simvol olmalıdır.').max(120),
  adminEmail: z.string().trim().toLowerCase().email('Düzgün e-poçt daxil edin.').max(191),
  adminPassword: z.string().min(8, 'Şifrə ən azı 8 simvol olmalıdır.').max(128),
  planId: z.string().min(1, 'Plan seçilməlidir.'),
  useTrial: z.boolean().optional().default(false),
});

export const assignSubscriptionSchema = z.object({
  planId: z.string().min(1),
  useTrial: z.boolean().optional().default(false),
  endsAt: z.string().datetime().optional().nullable(),
});

export const extendSubscriptionSchema = z.object({
  unit: z.enum(['DAY', 'MONTH', 'YEAR']),
  value: z.number().int().min(1).max(365),
});

export const suspendSubscriptionSchema = z.object({
  reason: z.string().trim().min(2).max(255).default('SuperAdmin tərəfindən dayandırıldı.'),
});

export const overrideUpdateSchema = z.object({
  overrides: z.array(
    z.object({
      permissionId: z.string().min(1),
      reason: z.string().trim().max(255).optional().default('Fərdi məhdudiyyət'),
    })
  ),
});

function slugifySafe(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'tenant'
  );
}

export async function listPermissionCatalog(includeInactive = true) {
  await bootstrapDatabase();
  await ensureSaasCatalogAndPlansSeeded();

  const items = await prisma.permissionCatalog.findMany({
    where: includeInactive ? undefined : { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { moduleKey: 'asc' }, { screenKey: 'asc' }],
  });

  return items.map((p) => ({
    id: p.id,
    moduleKey: p.moduleKey,
    moduleLabel: p.moduleLabel,
    screenKey: p.screenKey,
    screenLabel: p.screenLabel,
    actionKey: p.actionKey,
    actionLabel: p.actionLabel,
    code: p.code,
    isCustom: p.isCustom,
    isActive: p.isActive,
    sortOrder: p.sortOrder,
    description: p.description,
  }));
}

export async function createPermissionEntry(
  actor: AuthSessionContext,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  await ensureSaasCatalogAndPlansSeeded();
  const input = permissionCreateSchema.parse(rawInput);

  const normalizedAction =
    input.isCustom && !input.actionKey.startsWith('custom:')
      ? `custom:${input.actionKey}`
      : input.actionKey;
  const code = `${input.moduleKey}:${input.screenKey}:${normalizedAction}`;

  const dup = await prisma.permissionCatalog.findUnique({ where: { code } });
  if (dup) {
    throw new HttpApiError(409, 'PERMISSION_EXISTS', 'Bu icazə kodu artıq kataloqda mövcuddur.');
  }

  const created = await prisma.permissionCatalog.create({
    data: {
      moduleKey: input.moduleKey,
      moduleLabel: input.moduleLabel,
      screenKey: input.screenKey,
      screenLabel: input.screenLabel,
      actionKey: normalizedAction,
      actionLabel: input.actionLabel,
      code,
      isCustom: input.isCustom || normalizedAction.startsWith('custom:'),
      isActive: true,
      sortOrder: input.sortOrder,
      description: input.description,
    },
  });

  await writeAuditLog({
    tenantId: null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'PERMISSION_CATALOG_CREATED',
    entityType: 'PermissionCatalog',
    entityId: created.id,
    after: { code: created.code, isCustom: created.isCustom },
    ipAddress: ip,
  });

  return created;
}

export async function updatePermissionEntry(
  actor: AuthSessionContext,
  id: string,
  rawInput: {
    moduleLabel?: string;
    screenLabel?: string;
    actionLabel?: string;
    description?: string;
    sortOrder?: number;
  },
  ip?: string | null
) {
  await bootstrapDatabase();
  const existing = await prisma.permissionCatalog.findUnique({ where: { id } });
  if (!existing) {
    throw new HttpApiError(404, 'PERMISSION_NOT_FOUND', 'İcazə tapılmadı.');
  }

  const schema = z.object({
    moduleLabel: z.string().trim().min(2).max(120).optional(),
    screenLabel: z.string().trim().min(2).max(120).optional(),
    actionLabel: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(400).optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
  });
  const data = schema.parse(rawInput);

  const updated = await prisma.permissionCatalog.update({
    where: { id },
    data,
  });

  await writeAuditLog({
    tenantId: null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'PERMISSION_CATALOG_UPDATED',
    entityType: 'PermissionCatalog',
    entityId: id,
    before: existing,
    after: data,
    ipAddress: ip,
  });

  return updated;
}

export async function togglePermissionEntry(
  actor: AuthSessionContext,
  id: string,
  isActive: boolean,
  ip?: string | null
) {
  await bootstrapDatabase();
  const existing = await prisma.permissionCatalog.findUnique({ where: { id } });
  if (!existing) {
    throw new HttpApiError(404, 'PERMISSION_NOT_FOUND', 'İcazə tapılmadı.');
  }

  const updated = await prisma.permissionCatalog.update({
    where: { id },
    data: { isActive },
  });

  // Bump all tenants immediately since catalog entry availability changed
  await prisma.tenant.updateMany({
    data: { permissionsVersion: { increment: 1 } },
  });

  await writeAuditLog({
    tenantId: null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: isActive ? 'PERMISSION_ENABLED' : 'PERMISSION_DISABLED',
    entityType: 'PermissionCatalog',
    entityId: id,
    before: { code: existing.code, isActive: existing.isActive },
    after: { code: existing.code, isActive },
    ipAddress: ip,
  });

  return updated;
}

export async function listTenantsOverview() {
  await bootstrapDatabase();
  await ensureSaasCatalogAndPlansSeeded();

  const tenants = await prisma.tenant.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      users: {
        where: { role: 'Admin' },
        select: {
          id: true,
          fullName: true,
          email: true,
          isActive: true,
          lastLoginAt: true,
        },
        take: 1,
      },
      subscriptions: {
        where: { isCurrent: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: { plan: true },
      },
      _count: {
        select: { overrides: true, roles: true },
      },
    },
  });

  const now = new Date();
  const results = await Promise.all(
    tenants.map(async (t) => {
      const sub = t.subscriptions[0] ?? null;
      const lifecycle = sub ? evaluateSubscriptionLifecycle(sub, now) : null;
      const usage = await getTenantUsage(t.id);
      const admin = t.users[0] ?? null;

      return {
        id: t.id,
        name: t.name,
        slug: t.slug,
        status: t.status,
        permissionsVersion: t.permissionsVersion,
        overrideCount: t._count.overrides,
        roleCount: t._count.roles,
        admin,
        subscription: sub
          ? {
              id: sub.id,
              planId: sub.plan.id,
              planCode: sub.plan.code,
              planName: sub.plan.name,
              status: t.status === 'SUSPENDED' ? 'SUSPENDED' : lifecycle?.status ?? sub.status,
              readOnly: t.status === 'SUSPENDED' || Boolean(lifecycle?.readOnly),
              startsAt: sub.startsAt.toISOString(),
              endsAt: sub.endsAt ? sub.endsAt.toISOString() : null,
              trialEndsAt: sub.trialEndsAt ? sub.trialEndsAt.toISOString() : null,
              graceEndsAt: lifecycle?.graceEndsAt ? lifecycle.graceEndsAt.toISOString() : null,
              daysRemaining: lifecycle?.daysRemaining ?? null,
              limits: {
                maxOrganizations: sub.plan.maxOrganizations,
                maxWebsites: sub.plan.maxWebsites,
                maxUsers: sub.plan.maxUsers,
                maxStorageMb: sub.plan.maxStorageMb,
              },
            }
          : null,
        usage,
        createdAt: t.createdAt.toISOString(),
      };
    })
  );

  return results;
}

export async function getTenantDetail(tenantId: string) {
  await bootstrapDatabase();
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: {
      organizations: {
        include: {
          _count: { select: { websites: true } },
        },
      },
      users: {
        orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          title: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
          tenantRole: { select: { id: true, name: true } },
        },
      },
      subscriptions: {
        orderBy: { createdAt: 'desc' },
        include: {
          plan: {
            include: {
              permissions: { include: { permission: true } },
            },
          },
        },
      },
      overrides: {
        include: { permission: true },
        orderBy: { createdAt: 'desc' },
      },
      roles: {
        include: { _count: { select: { users: true, permissions: true } } },
      },
    },
  });

  if (!tenant) {
    throw new HttpApiError(404, 'TENANT_NOT_FOUND', 'Təşkilat (tenant) tapılmadı.');
  }

  const currentSub = tenant.subscriptions.find((s) => s.isCurrent) ?? null;
  const lifecycle = currentSub ? evaluateSubscriptionLifecycle(currentSub) : null;
  const usage = await getTenantUsage(tenant.id);

  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    status: tenant.status,
    permissionsVersion: tenant.permissionsVersion,
    createdAt: tenant.createdAt.toISOString(),
    usage,
    currentSubscription: currentSub
      ? {
          id: currentSub.id,
          planId: currentSub.plan.id,
          planCode: currentSub.plan.code,
          planName: currentSub.plan.name,
          status:
            tenant.status === 'SUSPENDED'
              ? 'SUSPENDED'
              : lifecycle?.status ?? currentSub.status,
          readOnly: tenant.status === 'SUSPENDED' || Boolean(lifecycle?.readOnly),
          startsAt: currentSub.startsAt.toISOString(),
          endsAt: currentSub.endsAt ? currentSub.endsAt.toISOString() : null,
          trialEndsAt: currentSub.trialEndsAt ? currentSub.trialEndsAt.toISOString() : null,
          graceEndsAt: lifecycle?.graceEndsAt ? lifecycle.graceEndsAt.toISOString() : null,
          daysRemaining: lifecycle?.daysRemaining ?? null,
          graceDaysRemaining: lifecycle?.graceDaysRemaining ?? null,
          suspendReason: currentSub.suspendReason,
          limits: {
            maxOrganizations: currentSub.plan.maxOrganizations,
            maxWebsites: currentSub.plan.maxWebsites,
            maxUsers: currentSub.plan.maxUsers,
            maxStorageMb: currentSub.plan.maxStorageMb,
          },
          planPermissionIds: currentSub.plan.permissions.map((p) => p.permissionId),
          planPermissionCodes: currentSub.plan.permissions.map((p) => p.permission.code),
        }
      : null,
    subscriptionHistory: tenant.subscriptions.map((s) => ({
      id: s.id,
      planName: s.plan.name,
      status: s.status,
      isCurrent: s.isCurrent,
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt ? s.endsAt.toISOString() : null,
      suspendReason: s.suspendReason,
      createdAt: s.createdAt.toISOString(),
    })),
    overrides: tenant.overrides.map((o) => ({
      id: o.id,
      permissionId: o.permissionId,
      code: o.permission.code,
      moduleLabel: o.permission.moduleLabel,
      screenLabel: o.permission.screenLabel,
      actionLabel: o.permission.actionLabel,
      effect: o.effect,
      reason: o.reason,
      createdAt: o.createdAt.toISOString(),
    })),
    organizations: tenant.organizations.map((o) => ({
      id: o.id,
      name: o.name,
      city: o.city,
      websiteCount: o._count.websites,
    })),
    users: tenant.users.map((u) => ({
      ...u,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      createdAt: u.createdAt.toISOString(),
    })),
    roles: tenant.roles.map((r) => ({
      id: r.id,
      name: r.name,
      isActive: r.isActive,
      userCount: r._count.users,
      permissionCount: r._count.permissions,
    })),
  };
}

export async function createTenantWithAdmin(
  actor: AuthSessionContext,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  await ensureSaasCatalogAndPlansSeeded();
  const input = createTenantAdminSchema.parse(rawInput);

  const [existingEmail, plan] = await Promise.all([
    prisma.userAccount.findUnique({ where: { email: input.adminEmail } }),
    prisma.subscriptionPlan.findUnique({ where: { id: input.planId } }),
  ]);
  if (existingEmail) {
    throw new HttpApiError(409, 'EMAIL_EXISTS', 'Bu e-poçt ünvanı artıq qeydiyyatdadır.');
  }
  if (!plan || !plan.isActive) {
    throw new HttpApiError(404, 'PLAN_NOT_AVAILABLE', 'Seçilən plan mövcud deyil və ya deaktivdir.');
  }

  const passwordHash = await hashPassword(input.adminPassword);
  const now = new Date();
  const suffix = crypto.randomBytes(3).toString('hex');
  const slug = `${slugifySafe(input.tenantName)}-${suffix}`;
  const orgId = `org-${slug}`;
  const siteId = `site-${slug}`;
  const useTrial = input.useTrial && plan.trialDays > 0;
  const trialEndsAt = useTrial ? computeTrialEndDate(now, plan.trialDays) : null;
  const endsAt = useTrial
    ? trialEndsAt
    : computeSubscriptionEndDate(now, plan.durationUnit as DurationUnit, plan.durationValue);

  const result = await prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: {
        name: input.tenantName,
        slug,
        status: 'ACTIVE',
        permissionsVersion: 1,
        createdByUserId: actor.userId,
      },
    });

    await tx.organization.create({
      data: {
        id: orgId,
        tenantId: tenant.id,
        name: input.tenantName,
        industry: 'Ümumi',
        categoryId: 'korporativ-sayt',
        subCategoryId: 'sirket-sayti',
        plan: plan.code,
        city: 'Bakı',
      },
    });

    const adminUser = await tx.userAccount.create({
      data: {
        tenantId: tenant.id,
        createdByUserId: actor.userId,
        fullName: input.adminFullName,
        email: input.adminEmail,
        passwordHash,
        role: 'Admin',
        title: 'Administrator',
        organizationId: orgId,
        organizationName: input.tenantName,
        websiteId: siteId,
        isActive: true,
      },
    });

    const subscription = await tx.adminSubscription.create({
      data: {
        tenantId: tenant.id,
        adminUserId: adminUser.id,
        planId: plan.id,
        status: useTrial ? 'TRIAL' : 'ACTIVE',
        startsAt: now,
        trialEndsAt,
        endsAt,
        isCurrent: true,
      },
    });

    return { tenant, adminUser, subscription };
  });

  await writeAuditLog({
    tenantId: result.tenant.id,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'TENANT_ADMIN_CREATED',
    entityType: 'Tenant',
    entityId: result.tenant.id,
    after: {
      tenantName: result.tenant.name,
      adminEmail: result.adminUser.email,
      planCode: plan.code,
      status: result.subscription.status,
    },
    ipAddress: ip,
  });

  return getTenantDetail(result.tenant.id);
}

export async function assignTenantPlan(
  actor: AuthSessionContext,
  tenantId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const input = assignSubscriptionSchema.parse(rawInput);

  const [tenant, plan, admin] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.subscriptionPlan.findUnique({ where: { id: input.planId } }),
    prisma.userAccount.findFirst({ where: { tenantId, role: 'Admin' } }),
  ]);
  if (!tenant) throw new HttpApiError(404, 'TENANT_NOT_FOUND', 'Tenant tapılmadı.');
  if (!plan || !plan.isActive) {
    throw new HttpApiError(404, 'PLAN_NOT_AVAILABLE', 'Plan mövcud deyil və ya deaktivdir.');
  }
  if (!admin) throw new HttpApiError(404, 'ADMIN_NOT_FOUND', 'Bu tenanta bağlı Admin tapılmadı.');

  const now = new Date();
  const useTrial = input.useTrial && plan.trialDays > 0;
  const trialEndsAt = useTrial ? computeTrialEndDate(now, plan.trialDays) : null;
  const endsAt = input.endsAt
    ? new Date(input.endsAt)
    : useTrial
      ? trialEndsAt
      : computeSubscriptionEndDate(now, plan.durationUnit as DurationUnit, plan.durationValue);

  const prev = await prisma.adminSubscription.findFirst({
    where: { tenantId, isCurrent: true },
    include: { plan: true },
  });

  await prisma.$transaction(async (tx) => {
    await tx.adminSubscription.updateMany({
      where: { tenantId, isCurrent: true },
      data: { isCurrent: false },
    });
    await tx.adminSubscription.create({
      data: {
        tenantId,
        adminUserId: admin.id,
        planId: plan.id,
        status: useTrial ? 'TRIAL' : 'ACTIVE',
        startsAt: now,
        trialEndsAt,
        endsAt,
        isCurrent: true,
      },
    });
    await tx.tenant.update({
      where: { id: tenantId },
      data: {
        status: 'ACTIVE',
        permissionsVersion: { increment: 1 },
      },
    });
  });

  await dispatchNotification({
    tenantId,
    userId: admin.id,
    recipientEmail: admin.email,
    type: 'SUBSCRIPTION_UPDATED',
    title: 'Abunəlik planınız yeniləndi',
    message: `Hesabınıza "${plan.name}" planı təyin edildi. Mövcud məlumatlarınız qorunur; yeni icazə və limitlər dərhal qüvvəyə mindi.`,
    dedupeKey: `sub-updated:${tenantId}:${plan.id}:${now.toISOString().slice(0, 16)}`,
  });

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'SUBSCRIPTION_PLAN_CHANGED',
    entityType: 'AdminSubscription',
    entityId: tenantId,
    before: prev ? { planCode: prev.plan.code, status: prev.status } : null,
    after: { planCode: plan.code, endsAt: endsAt?.toISOString() ?? null },
    ipAddress: ip,
  });

  return getTenantDetail(tenantId);
}

export async function extendTenantSubscription(
  actor: AuthSessionContext,
  tenantId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const input = extendSubscriptionSchema.parse(rawInput);

  const sub = await prisma.adminSubscription.findFirst({
    where: { tenantId, isCurrent: true },
    orderBy: { createdAt: 'desc' },
  });
  if (!sub) {
    throw new HttpApiError(404, 'SUBSCRIPTION_NOT_FOUND', 'Aktiv abunəlik tapılmadı.');
  }

  const nextEndsAt = extendEndDate(sub.endsAt, input.unit, input.value);

  await prisma.$transaction(async (tx) => {
    await tx.adminSubscription.update({
      where: { id: sub.id },
      data: {
        endsAt: nextEndsAt,
        graceEndsAt: null,
        status: 'ACTIVE',
        suspendedAt: null,
        suspendReason: null,
      },
    });
    await tx.tenant.update({
      where: { id: tenantId },
      data: { status: 'ACTIVE', permissionsVersion: { increment: 1 } },
    });
  });

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'SUBSCRIPTION_EXTENDED',
    entityType: 'AdminSubscription',
    entityId: sub.id,
    before: { endsAt: sub.endsAt?.toISOString() ?? null, status: sub.status },
    after: { endsAt: nextEndsAt.toISOString(), status: 'ACTIVE' },
    ipAddress: ip,
  });

  return getTenantDetail(tenantId);
}

export async function suspendTenantSubscription(
  actor: AuthSessionContext,
  tenantId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const input = suspendSubscriptionSchema.parse(rawInput);

  const sub = await prisma.adminSubscription.findFirst({
    where: { tenantId, isCurrent: true },
    orderBy: { createdAt: 'desc' },
  });
  if (!sub) {
    throw new HttpApiError(404, 'SUBSCRIPTION_NOT_FOUND', 'Aktiv abunəlik tapılmadı.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.adminSubscription.update({
      where: { id: sub.id },
      data: {
        status: 'SUSPENDED',
        suspendedAt: new Date(),
        suspendReason: input.reason,
      },
    });
    await tx.tenant.update({
      where: { id: tenantId },
      data: { status: 'SUSPENDED', permissionsVersion: { increment: 1 } },
    });
  });

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'SUBSCRIPTION_SUSPENDED',
    entityType: 'AdminSubscription',
    entityId: sub.id,
    before: { status: sub.status },
    after: { status: 'SUSPENDED', reason: input.reason },
    ipAddress: ip,
  });

  return getTenantDetail(tenantId);
}

export async function resumeTenantSubscription(
  actor: AuthSessionContext,
  tenantId: string,
  ip?: string | null
) {
  await bootstrapDatabase();
  const sub = await prisma.adminSubscription.findFirst({
    where: { tenantId, isCurrent: true },
    orderBy: { createdAt: 'desc' },
  });
  if (!sub) {
    throw new HttpApiError(404, 'SUBSCRIPTION_NOT_FOUND', 'Abunəlik tapılmadı.');
  }

  const lifecycle = evaluateSubscriptionLifecycle({
    status: 'ACTIVE',
    endsAt: sub.endsAt,
    trialEndsAt: sub.trialEndsAt,
    suspendedAt: null,
  });

  await prisma.$transaction(async (tx) => {
    await tx.adminSubscription.update({
      where: { id: sub.id },
      data: {
        status: lifecycle.status,
        suspendedAt: null,
        suspendReason: null,
        graceEndsAt: lifecycle.graceEndsAt,
      },
    });
    await tx.tenant.update({
      where: { id: tenantId },
      data: { status: 'ACTIVE', permissionsVersion: { increment: 1 } },
    });
  });

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'SUBSCRIPTION_RESUMED',
    entityType: 'AdminSubscription',
    entityId: sub.id,
    before: { status: sub.status },
    after: { status: lifecycle.status },
    ipAddress: ip,
  });

  return getTenantDetail(tenantId);
}

export async function setTenantOverrides(
  actor: AuthSessionContext,
  tenantId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const input = overrideUpdateSchema.parse(rawInput);

  const [tenant, admin] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.userAccount.findFirst({ where: { tenantId, role: 'Admin' } }),
  ]);
  if (!tenant) throw new HttpApiError(404, 'TENANT_NOT_FOUND', 'Tenant tapılmadı.');
  if (!admin) throw new HttpApiError(404, 'ADMIN_NOT_FOUND', 'Bu tenanta bağlı Admin tapılmadı.');

  const permIds = Array.from(new Set(input.overrides.map((o) => o.permissionId)));
  const validPerms =
    permIds.length > 0
      ? await prisma.permissionCatalog.findMany({
          where: { id: { in: permIds } },
          select: { id: true, code: true },
        })
      : [];
  const validSet = new Set(validPerms.map((p) => p.id));

  const reasonByPerm = new Map(input.overrides.map((o) => [o.permissionId, o.reason]));
  const prevOverrides = await prisma.adminPermissionOverride.findMany({
    where: { tenantId },
    include: { permission: { select: { code: true } } },
  });

  await prisma.$transaction(async (tx) => {
    await tx.adminPermissionOverride.deleteMany({ where: { tenantId } });
    const rows = Array.from(validSet).map((permissionId) => ({
      tenantId,
      adminUserId: admin.id,
      permissionId,
      effect: 'DENY',
      reason: reasonByPerm.get(permissionId) || 'Fərdi məhdudiyyət',
      createdByUserId: actor.userId,
    }));
    if (rows.length > 0) {
      await tx.adminPermissionOverride.createMany({ data: rows });
    }
  });

  await bumpTenantPermissionsVersion(tenantId);

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'ADMIN_OVERRIDES_UPDATED',
    entityType: 'AdminPermissionOverride',
    entityId: tenantId,
    before: { denied: prevOverrides.map((o) => o.permission.code) },
    after: { denied: validPerms.map((p) => p.code) },
    ipAddress: ip,
  });

  return getTenantDetail(tenantId);
}

export async function removeTenantOverride(
  actor: AuthSessionContext,
  tenantId: string,
  permissionId: string,
  ip?: string | null
) {
  await bootstrapDatabase();
  const existing = await prisma.adminPermissionOverride.findUnique({
    where: { tenantId_permissionId: { tenantId, permissionId } },
    include: { permission: { select: { code: true } } },
  });
  if (!existing) {
    throw new HttpApiError(404, 'OVERRIDE_NOT_FOUND', 'Məhdudiyyət tapılmadı.');
  }

  await prisma.adminPermissionOverride.delete({
    where: { id: existing.id },
  });
  await bumpTenantPermissionsVersion(tenantId);

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'ADMIN_OVERRIDE_REMOVED',
    entityType: 'AdminPermissionOverride',
    entityId: existing.id,
    before: { code: existing.permission.code, reason: existing.reason },
    ipAddress: ip,
  });

  return getTenantDetail(tenantId);
}
