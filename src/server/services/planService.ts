import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { ensureSaasCatalogAndPlansSeeded } from '../db/saasCatalogSeed';
import { HttpApiError } from '../security/middleware';
import { writeAuditLog } from './auditService';
import {
  bumpPermissionsVersionForPlan,
  type AuthSessionContext,
} from './saasPermissionService';

export const planInputSchema = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{2,60}$/, 'Plan kodu yalnız kiçik hərf, rəqəm, "-" və "_" ola bilər.'),
  name: z.string().trim().min(2, 'Plan adı ən azı 2 simvol olmalıdır.').max(140),
  description: z.string().trim().max(1000).optional().default(''),
  price: z.number().min(0).max(1_000_000),
  currency: z.enum(['AZN', 'USD', 'EUR']).default('AZN'),
  durationUnit: z.enum(['DAY', 'MONTH', 'YEAR', 'UNLIMITED']).default('MONTH'),
  durationValue: z.number().int().min(1).max(3650).default(1),
  trialDays: z.number().int().min(0).max(365).default(0),
  maxOrganizations: z.number().int().min(-1).max(10_000).default(1),
  maxWebsites: z.number().int().min(-1).max(50_000).default(1),
  maxUsers: z.number().int().min(-1).max(100_000).default(5),
  maxStorageMb: z.number().int().min(-1).max(10_000_000).default(500),
  isActive: z.boolean().optional().default(true),
  permissionIds: z.array(z.string().min(1)).optional(),
});

export const planUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Plan adı ən azı 2 simvol olmalıdır.').max(140).optional(),
  description: z.string().trim().max(1000).optional(),
  price: z.number().min(0).max(1_000_000).optional(),
  currency: z.enum(['AZN', 'USD', 'EUR']).optional(),
  durationUnit: z.enum(['DAY', 'MONTH', 'YEAR', 'UNLIMITED']).optional(),
  durationValue: z.number().int().min(1).max(3650).optional(),
  trialDays: z.number().int().min(0).max(365).optional(),
  maxOrganizations: z.number().int().min(-1).max(10_000).optional(),
  maxWebsites: z.number().int().min(-1).max(50_000).optional(),
  maxUsers: z.number().int().min(-1).max(100_000).optional(),
  maxStorageMb: z.number().int().min(-1).max(10_000_000).optional(),
  isActive: z.boolean().optional(),
  permissionIds: z.array(z.string().min(1)).optional(),
});

export const planPermissionsSchema = z.object({
  permissionIds: z.array(z.string().min(1)),
});

function formatPlan(plan: {
  id: string;
  code: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  durationUnit: string;
  durationValue: number;
  trialDays: number;
  maxOrganizations: number;
  maxWebsites: number;
  maxUsers: number;
  maxStorageMb: number;
  isActive: boolean;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
  permissions?: Array<{ permission: { id: string; code: string } }>;
  _count?: { subscriptions: number };
}) {
  return {
    id: plan.id,
    code: plan.code,
    name: plan.name,
    description: plan.description,
    price: plan.price,
    currency: plan.currency,
    durationUnit: plan.durationUnit,
    durationValue: plan.durationValue,
    trialDays: plan.trialDays,
    maxOrganizations: plan.maxOrganizations,
    maxWebsites: plan.maxWebsites,
    maxUsers: plan.maxUsers,
    maxStorageMb: plan.maxStorageMb,
    isActive: plan.isActive,
    isSystem: plan.isSystem,
    activeSubscriptions: plan._count?.subscriptions ?? 0,
    permissionIds: plan.permissions?.map((p) => p.permission.id) ?? [],
    permissionCodes: plan.permissions?.map((p) => p.permission.code) ?? [],
    createdAt: plan.createdAt.toISOString(),
    updatedAt: plan.updatedAt.toISOString(),
  };
}

export async function listPlans(includeInactive = true) {
  await bootstrapDatabase();
  await ensureSaasCatalogAndPlansSeeded();

  const plans = await prisma.subscriptionPlan.findMany({
    where: includeInactive ? undefined : { isActive: true },
    orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
    include: {
      permissions: { include: { permission: { select: { id: true, code: true } } } },
      _count: {
        select: { subscriptions: { where: { isCurrent: true } } },
      },
    },
  });

  return plans.map(formatPlan);
}

export async function getPlanById(planId: string) {
  await bootstrapDatabase();
  await ensureSaasCatalogAndPlansSeeded();

  const plan = await prisma.subscriptionPlan.findUnique({
    where: { id: planId },
    include: {
      permissions: { include: { permission: { select: { id: true, code: true } } } },
      _count: {
        select: { subscriptions: { where: { isCurrent: true } } },
      },
    },
  });
  if (!plan) {
    throw new HttpApiError(404, 'PLAN_NOT_FOUND', 'Abunəlik planı tapılmadı.');
  }
  return formatPlan(plan);
}

export async function createPlan(actor: AuthSessionContext, rawInput: unknown, ip?: string | null) {
  await bootstrapDatabase();
  await ensureSaasCatalogAndPlansSeeded();
  const input = planInputSchema.parse(rawInput);

  const dup = await prisma.subscriptionPlan.findUnique({
    where: { code: input.code },
  });
  if (dup) {
    throw new HttpApiError(409, 'PLAN_CODE_EXISTS', 'Bu plan kodu artıq mövcuddur.');
  }

  let validPermIds: string[] = [];
  if (input.permissionIds && input.permissionIds.length > 0) {
    const found = await prisma.permissionCatalog.findMany({
      where: { id: { in: input.permissionIds } },
      select: { id: true },
    });
    validPermIds = found.map((f) => f.id);
  }

  const created = await prisma.$transaction(async (tx) => {
    const plan = await tx.subscriptionPlan.create({
      data: {
        code: input.code,
        name: input.name,
        description: input.description,
        price: input.price,
        currency: input.currency,
        durationUnit: input.durationUnit,
        durationValue: input.durationUnit === 'UNLIMITED' ? 0 : input.durationValue,
        trialDays: input.trialDays,
        maxOrganizations: input.maxOrganizations,
        maxWebsites: input.maxWebsites,
        maxUsers: input.maxUsers,
        maxStorageMb: input.maxStorageMb,
        isActive: input.isActive,
        isSystem: false,
      },
    });
    if (validPermIds.length > 0) {
      await tx.planPermission.createMany({
        data: validPermIds.map((permissionId) => ({ planId: plan.id, permissionId })),
      });
    }
    return plan;
  });

  await writeAuditLog({
    tenantId: null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'PLAN_CREATED',
    entityType: 'SubscriptionPlan',
    entityId: created.id,
    after: { ...input, permissionCount: validPermIds.length },
    ipAddress: ip,
  });

  return getPlanById(created.id);
}

export async function updatePlan(
  actor: AuthSessionContext,
  planId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const existing = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
  if (!existing) {
    throw new HttpApiError(404, 'PLAN_NOT_FOUND', 'Abunəlik planı tapılmadı.');
  }

  const input = planUpdateSchema.parse(rawInput);
  const { permissionIds, ...fields } = input;

  await prisma.$transaction(async (tx) => {
    await tx.subscriptionPlan.update({
      where: { id: planId },
      data: {
        ...fields,
        durationValue:
          (fields.durationUnit ?? existing.durationUnit) === 'UNLIMITED'
            ? 0
            : fields.durationValue ?? existing.durationValue,
      },
    });

    if (permissionIds !== undefined) {
      const valid = await tx.permissionCatalog.findMany({
        where: { id: { in: permissionIds } },
        select: { id: true },
      });
      await tx.planPermission.deleteMany({ where: { planId } });
      if (valid.length > 0) {
        await tx.planPermission.createMany({
          data: valid.map((p) => ({ planId, permissionId: p.id })),
        });
      }
    }
  });

  await bumpPermissionsVersionForPlan(planId);

  const after = await getPlanById(planId);
  await writeAuditLog({
    tenantId: null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'PLAN_UPDATED',
    entityType: 'SubscriptionPlan',
    entityId: planId,
    before: existing,
    after: { ...fields, permissionCount: after.permissionIds.length },
    ipAddress: ip,
  });

  return after;
}

export async function updatePlanPermissions(
  actor: AuthSessionContext,
  planId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const existing = await prisma.subscriptionPlan.findUnique({
    where: { id: planId },
    include: { permissions: { select: { permissionId: true } } },
  });
  if (!existing) {
    throw new HttpApiError(404, 'PLAN_NOT_FOUND', 'Abunəlik planı tapılmadı.');
  }

  const { permissionIds } = planPermissionsSchema.parse(rawInput);
  const uniqueIds = Array.from(new Set(permissionIds));
  const valid =
    uniqueIds.length > 0
      ? await prisma.permissionCatalog.findMany({
          where: { id: { in: uniqueIds } },
          select: { id: true },
        })
      : [];

  await prisma.$transaction(async (tx) => {
    await tx.planPermission.deleteMany({ where: { planId } });
    if (valid.length > 0) {
      await tx.planPermission.createMany({
        data: valid.map((p) => ({ planId, permissionId: p.id })),
      });
    }
  });

  // Immediate propagation to every tenant on this plan
  await bumpPermissionsVersionForPlan(planId);

  await writeAuditLog({
    tenantId: null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'PLAN_PERMISSIONS_UPDATED',
    entityType: 'SubscriptionPlan',
    entityId: planId,
    before: { permissionCount: existing.permissions.length },
    after: { permissionCount: valid.length },
    ipAddress: ip,
  });

  return getPlanById(planId);
}

export async function clonePlan(actor: AuthSessionContext, planId: string, ip?: string | null) {
  await bootstrapDatabase();
  const source = await prisma.subscriptionPlan.findUnique({
    where: { id: planId },
    include: { permissions: true },
  });
  if (!source) {
    throw new HttpApiError(404, 'PLAN_NOT_FOUND', 'Kopyalanacaq plan tapılmadı.');
  }

  const suffix = crypto.randomBytes(2).toString('hex');
  const nextCode = `${source.code}-copy-${suffix}`.slice(0, 60);

  const cloned = await prisma.$transaction(async (tx) => {
    const plan = await tx.subscriptionPlan.create({
      data: {
        code: nextCode,
        name: `${source.name} (Kopya)`,
        description: source.description,
        price: source.price,
        currency: source.currency,
        durationUnit: source.durationUnit,
        durationValue: source.durationValue,
        trialDays: source.trialDays,
        maxOrganizations: source.maxOrganizations,
        maxWebsites: source.maxWebsites,
        maxUsers: source.maxUsers,
        maxStorageMb: source.maxStorageMb,
        isActive: false,
        isSystem: false,
      },
    });
    if (source.permissions.length > 0) {
      await tx.planPermission.createMany({
        data: source.permissions.map((p) => ({
          planId: plan.id,
          permissionId: p.permissionId,
        })),
      });
    }
    return plan;
  });

  await writeAuditLog({
    tenantId: null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'PLAN_CLONED',
    entityType: 'SubscriptionPlan',
    entityId: cloned.id,
    before: { sourcePlanId: source.id, sourceCode: source.code },
    after: { code: cloned.code, name: cloned.name },
    ipAddress: ip,
  });

  return getPlanById(cloned.id);
}

export async function togglePlanStatus(
  actor: AuthSessionContext,
  planId: string,
  isActive: boolean,
  ip?: string | null
) {
  await bootstrapDatabase();
  const existing = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
  if (!existing) {
    throw new HttpApiError(404, 'PLAN_NOT_FOUND', 'Abunəlik planı tapılmadı.');
  }

  await prisma.subscriptionPlan.update({
    where: { id: planId },
    data: { isActive },
  });

  await writeAuditLog({
    tenantId: null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: isActive ? 'PLAN_ACTIVATED' : 'PLAN_DEACTIVATED',
    entityType: 'SubscriptionPlan',
    entityId: planId,
    before: { isActive: existing.isActive },
    after: { isActive },
    ipAddress: ip,
  });

  return getPlanById(planId);
}
