import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { HttpApiError } from '../security/middleware';
import { writeAuditLog } from './auditService';
import {
  assertTenantLimit,
  getTenantUsage,
  type AuthSessionContext,
} from './saasPermissionService';

function normalizeDomain(raw: string): { name: string; domain: string } {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/\s+/g, '-');
  if (!cleaned) {
    return { name: 'yeni-sayt.az', domain: 'https://yeni-sayt.az' };
  }
  const hasDot = cleaned.includes('.');
  const host = hasDot
    ? cleaned.replace(/[^a-z0-9.-]/g, '')
    : `${cleaned.replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'sayt'}.az`;
  return { name: host, domain: `https://${host}` };
}

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, 'Müəssisə adı ən azı 2 simvol olmalıdır.').max(140),
  city: z.string().trim().max(100).optional().default('Bakı'),
  categoryId: z.string().trim().min(1).max(100).optional().default('diger-sayt-novleri'),
  subCategoryId: z.string().trim().min(1).max(100).optional().default('diger'),
  industry: z.string().trim().max(160).optional(),
  description: z.string().trim().max(1000).optional().default(''),
  createInitialWebsite: z.boolean().optional().default(true),
  initialSiteName: z.string().trim().max(140).optional(),
  initialSiteDomain: z.string().trim().max(191).optional(),
  initialSiteThemeId: z.string().trim().max(80).optional().default('modern'),
});

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2, 'Müəssisə adı ən azı 2 simvol olmalıdır.').max(140).optional(),
  city: z.string().trim().max(100).optional(),
  categoryId: z.string().trim().min(1).max(100).optional(),
  subCategoryId: z.string().trim().min(1).max(100).optional(),
  industry: z.string().trim().max(160).optional(),
  description: z.string().trim().max(1000).optional(),
});

export const createWebsiteSchema = z.object({
  organizationId: z.string().trim().min(1, 'Müəssisə seçilməlidir.'),
  name: z.string().trim().max(140).optional().default(''),
  domain: z.string().trim().max(191).optional().default(''),
  themeId: z.string().trim().max(80).optional().default('modern'),
  status: z.enum(['draft', 'published']).optional().default('draft'),
  categoryId: z.string().trim().min(1).max(100).optional(),
  subCategoryId: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(1000).optional().default(''),
});

export const updateWebsiteSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  domain: z.string().trim().max(191).optional(),
  themeId: z.string().trim().max(80).optional(),
  status: z.enum(['draft', 'published']).optional(),
  categoryId: z.string().trim().min(1).max(100).optional(),
  subCategoryId: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(1000).optional(),
});

function formatOrgWithSites(org: {
  id: string;
  tenantId: string | null;
  name: string;
  industry: string;
  categoryId: string;
  subCategoryId: string;
  plan: string;
  city: string;
  description: string;
  createdAt: Date;
  websites: Array<{
    id: string;
    organizationId: string;
    name: string;
    domain: string;
    status: string;
    categoryId: string;
    subCategoryId: string;
    description: string;
    createdAt: Date;
  }>;
}) {
  return {
    id: org.id,
    tenantId: org.tenantId,
    name: org.name,
    industry: org.industry,
    categoryId: org.categoryId,
    subCategoryId: org.subCategoryId,
    plan: org.plan,
    city: org.city,
    description: org.description,
    createdAt: org.createdAt.toISOString(),
    websites: org.websites.map((w) => ({
      id: w.id,
      organizationId: w.organizationId,
      name: w.name,
      domain: w.domain,
      themeId: 'modern',
      status: w.status === 'published' ? ('published' as const) : ('draft' as const),
      categoryId: w.categoryId,
      subCategoryId: w.subCategoryId,
      description: w.description,
      createdAt: w.createdAt.toISOString(),
    })),
  };
}

async function getTenantQuotaSnapshot(actor: AuthSessionContext) {
  if (!actor.tenantId) {
    return { usage: null, limits: null };
  }
  const [usage, sub] = await Promise.all([
    getTenantUsage(actor.tenantId),
    prisma.adminSubscription.findFirst({
      where: { tenantId: actor.tenantId, isCurrent: true },
      orderBy: { createdAt: 'desc' },
      include: { plan: true },
    }),
  ]);
  return {
    usage,
    limits: sub
      ? {
          maxOrganizations: sub.plan.maxOrganizations,
          maxWebsites: sub.plan.maxWebsites,
          maxUsers: sub.plan.maxUsers,
          maxStorageMb: sub.plan.maxStorageMb,
        }
      : null,
  };
}

export async function listTenantOrganizations(actor: AuthSessionContext) {
  await bootstrapDatabase();

  const where =
    actor.role === 'SuperAdmin'
      ? undefined
      : { tenantId: actor.tenantId ?? '__none__' };

  const [orgs, quota] = await Promise.all([
    prisma.organization.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        websites: { orderBy: { createdAt: 'asc' } },
      },
    }),
    getTenantQuotaSnapshot(actor),
  ]);

  return {
    items: orgs.map(formatOrgWithSites),
    usage: quota.usage,
    limits: quota.limits,
  };
}

export async function createTenantOrganization(
  actor: AuthSessionContext,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const input = createOrganizationSchema.parse(rawInput);

  if (actor.role !== 'SuperAdmin') {
    if (!actor.tenantId) {
      throw new HttpApiError(403, 'TENANT_REQUIRED', 'Təşkilat konteksti tapılmadı.');
    }
    await assertTenantLimit(actor.tenantId, 'organizations', 1);
    if (input.createInitialWebsite) {
      await assertTenantLimit(actor.tenantId, 'websites', 1);
    }
  }

  const orgId = `org-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const planCode = actor.subscription?.planCode || 'starter';
  const industry = input.industry?.trim() || `${input.categoryId} / ${input.subCategoryId}`;

  const created = await prisma.$transaction(async (tx) => {
    const org = await tx.organization.create({
      data: {
        id: orgId,
        tenantId: actor.tenantId ?? null,
        name: input.name,
        industry,
        categoryId: input.categoryId,
        subCategoryId: input.subCategoryId,
        plan: planCode,
        city: input.city || 'Bakı',
        description: input.description || '',
      },
    });

    const websites: Array<{
      id: string;
      organizationId: string;
      name: string;
      domain: string;
      status: string;
      categoryId: string;
      subCategoryId: string;
      description: string;
      createdAt: Date;
    }> = [];

    if (input.createInitialWebsite) {
      const normalized = normalizeDomain(
        input.initialSiteDomain || input.initialSiteName || input.name
      );
      const site = await tx.website.create({
        data: {
          id: `site-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          organizationId: org.id,
          name: input.initialSiteName?.trim() || normalized.name,
          domain: normalized.domain,
          status: 'draft',
          categoryId: input.categoryId,
          subCategoryId: input.subCategoryId,
          description: '',
        },
      });
      websites.push(site);
    }

    return { ...org, websites };
  });

  await writeAuditLog({
    tenantId: actor.tenantId ?? null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'ORGANIZATION_CREATED',
    entityType: 'Organization',
    entityId: created.id,
    after: {
      name: created.name,
      city: created.city,
      initialWebsiteCount: created.websites.length,
    },
    ipAddress: ip,
  });

  const quota = await getTenantQuotaSnapshot(actor);
  return {
    organization: formatOrgWithSites(created),
    usage: quota.usage,
    limits: quota.limits,
  };
}

export async function updateTenantOrganization(
  actor: AuthSessionContext,
  orgId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const input = updateOrganizationSchema.parse(rawInput);

  const existing = await prisma.organization.findFirst({
    where:
      actor.role === 'SuperAdmin'
        ? { id: orgId }
        : { id: orgId, tenantId: actor.tenantId ?? '__none__' },
  });
  if (!existing) {
    throw new HttpApiError(404, 'ORGANIZATION_NOT_FOUND', 'Müəssisə tapılmadı.');
  }

  const updated = await prisma.organization.update({
    where: { id: existing.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.city !== undefined ? { city: input.city } : {}),
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
      ...(input.subCategoryId !== undefined ? { subCategoryId: input.subCategoryId } : {}),
      ...(input.industry !== undefined ? { industry: input.industry } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
    },
    include: { websites: { orderBy: { createdAt: 'asc' } } },
  });

  await writeAuditLog({
    tenantId: existing.tenantId ?? actor.tenantId ?? null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'ORGANIZATION_UPDATED',
    entityType: 'Organization',
    entityId: updated.id,
    before: { name: existing.name, city: existing.city },
    after: { name: updated.name, city: updated.city },
    ipAddress: ip,
  });

  return { organization: formatOrgWithSites(updated) };
}

export async function deleteTenantOrganization(
  actor: AuthSessionContext,
  orgId: string,
  ip?: string | null
) {
  await bootstrapDatabase();

  const existing = await prisma.organization.findFirst({
    where:
      actor.role === 'SuperAdmin'
        ? { id: orgId }
        : { id: orgId, tenantId: actor.tenantId ?? '__none__' },
    include: { _count: { select: { websites: true } } },
  });
  if (!existing) {
    throw new HttpApiError(404, 'ORGANIZATION_NOT_FOUND', 'Müəssisə tapılmadı.');
  }

  await prisma.organization.delete({ where: { id: existing.id } });

  await writeAuditLog({
    tenantId: existing.tenantId ?? actor.tenantId ?? null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'ORGANIZATION_DELETED',
    entityType: 'Organization',
    entityId: existing.id,
    before: { name: existing.name, websiteCount: existing._count.websites },
    ipAddress: ip,
  });

  const quota = await getTenantQuotaSnapshot(actor);
  return { deleted: true, usage: quota.usage, limits: quota.limits };
}

export async function createTenantWebsite(
  actor: AuthSessionContext,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const input = createWebsiteSchema.parse(rawInput);

  const parentOrg = await prisma.organization.findFirst({
    where:
      actor.role === 'SuperAdmin'
        ? { id: input.organizationId }
        : { id: input.organizationId, tenantId: actor.tenantId ?? '__none__' },
  });
  if (!parentOrg) {
    throw new HttpApiError(404, 'ORGANIZATION_NOT_FOUND', 'Seçilmiş müəssisə tapılmadı.');
  }

  if (actor.role !== 'SuperAdmin') {
    if (!actor.tenantId) {
      throw new HttpApiError(403, 'TENANT_REQUIRED', 'Təşkilat konteksti tapılmadı.');
    }
    await assertTenantLimit(actor.tenantId, 'websites', 1);
  }

  const rawDomain = input.domain.trim() || input.name.trim();
  if (rawDomain.length < 2) {
    throw new HttpApiError(400, 'INVALID_DOMAIN', 'Sayt adı və ya domen daxil edilməlidir.');
  }

  const normalized = normalizeDomain(rawDomain);
  const website = await prisma.website.create({
    data: {
      id: `site-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      organizationId: parentOrg.id,
      name: input.name.trim() || normalized.name,
      domain: normalized.domain,
      status: input.status,
      categoryId: input.categoryId || parentOrg.categoryId,
      subCategoryId: input.subCategoryId || parentOrg.subCategoryId,
      description: input.description || '',
    },
  });

  await writeAuditLog({
    tenantId: parentOrg.tenantId ?? actor.tenantId ?? null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'WEBSITE_CREATED',
    entityType: 'Website',
    entityId: website.id,
    after: {
      organizationId: parentOrg.id,
      organizationName: parentOrg.name,
      name: website.name,
      domain: website.domain,
    },
    ipAddress: ip,
  });

  const quota = await getTenantQuotaSnapshot(actor);
  return {
    website: {
      id: website.id,
      organizationId: website.organizationId,
      name: website.name,
      domain: website.domain,
      themeId: input.themeId || 'modern',
      status: website.status === 'published' ? ('published' as const) : ('draft' as const),
      categoryId: website.categoryId,
      subCategoryId: website.subCategoryId,
      description: website.description,
      createdAt: website.createdAt.toISOString(),
    },
    usage: quota.usage,
    limits: quota.limits,
  };
}

export async function updateTenantWebsite(
  actor: AuthSessionContext,
  siteId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const input = updateWebsiteSchema.parse(rawInput);

  const existing = await prisma.website.findFirst({
    where:
      actor.role === 'SuperAdmin'
        ? { id: siteId }
        : {
            id: siteId,
            organization: { tenantId: actor.tenantId ?? '__none__' },
          },
    include: { organization: { select: { tenantId: true } } },
  });
  if (!existing) {
    throw new HttpApiError(404, 'WEBSITE_NOT_FOUND', 'Sayt tapılmadı.');
  }

  const normalizedDomain =
    input.domain !== undefined ? normalizeDomain(input.domain).domain : undefined;

  const updated = await prisma.website.update({
    where: { id: existing.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(normalizedDomain !== undefined ? { domain: normalizedDomain } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
      ...(input.subCategoryId !== undefined ? { subCategoryId: input.subCategoryId } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
    },
  });

  await writeAuditLog({
    tenantId: existing.organization.tenantId ?? actor.tenantId ?? null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'WEBSITE_UPDATED',
    entityType: 'Website',
    entityId: updated.id,
    before: { name: existing.name, domain: existing.domain, status: existing.status },
    after: { name: updated.name, domain: updated.domain, status: updated.status },
    ipAddress: ip,
  });

  return {
    website: {
      id: updated.id,
      organizationId: updated.organizationId,
      name: updated.name,
      domain: updated.domain,
      themeId: input.themeId || 'modern',
      status: updated.status === 'published' ? ('published' as const) : ('draft' as const),
      categoryId: updated.categoryId,
      subCategoryId: updated.subCategoryId,
      description: updated.description,
      createdAt: updated.createdAt.toISOString(),
    },
  };
}

export async function deleteTenantWebsite(
  actor: AuthSessionContext,
  siteId: string,
  ip?: string | null
) {
  await bootstrapDatabase();

  const existing = await prisma.website.findFirst({
    where:
      actor.role === 'SuperAdmin'
        ? { id: siteId }
        : {
            id: siteId,
            organization: { tenantId: actor.tenantId ?? '__none__' },
          },
    include: { organization: { select: { tenantId: true } } },
  });
  if (!existing) {
    throw new HttpApiError(404, 'WEBSITE_NOT_FOUND', 'Sayt tapılmadı.');
  }

  await prisma.website.delete({ where: { id: existing.id } });

  await writeAuditLog({
    tenantId: existing.organization.tenantId ?? actor.tenantId ?? null,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'WEBSITE_DELETED',
    entityType: 'Website',
    entityId: existing.id,
    before: { name: existing.name, domain: existing.domain },
    ipAddress: ip,
  });

  const quota = await getTenantQuotaSnapshot(actor);
  return { deleted: true, usage: quota.usage, limits: quota.limits };
}
