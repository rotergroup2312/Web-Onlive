import { z } from 'zod';
import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { HttpApiError } from '../security/middleware';
import { hashPassword } from '../security/authCrypto';
import { writeAuditLog } from './auditService';
import {
  assertTenantLimit,
  bumpTenantPermissionsVersion,
  type AuthSessionContext,
} from './saasPermissionService';

export const tenantRoleCreateSchema = z.object({
  name: z.string().trim().min(2, 'Vəzifə adı ən azı 2 simvol olmalıdır.').max(120),
  description: z.string().trim().max(400).optional().default(''),
  permissionIds: z.array(z.string().min(1)).optional().default([]),
});

export const tenantRoleUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).optional(),
  isActive: z.boolean().optional(),
  permissionIds: z.array(z.string().min(1)).optional(),
});

export const tenantUserCreateSchema = z.object({
  fullName: z.string().trim().min(3, 'Ad və soyad ən azı 3 simvol olmalıdır.').max(120),
  email: z.string().trim().toLowerCase().email('Düzgün e-poçt daxil edin.').max(191),
  password: z.string().min(8, 'Şifrə ən azı 8 simvol olmalıdır.').max(128),
  title: z.string().trim().max(120).optional().default('İstifadəçi'),
  tenantRoleId: z.string().min(1, 'Vəzifə seçilməlidir.'),
});

export const tenantUserUpdateSchema = z.object({
  fullName: z.string().trim().min(3).max(120).optional(),
  title: z.string().trim().max(120).optional(),
  tenantRoleId: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
});

export const resetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'Yeni şifrə ən azı 8 simvol olmalıdır.').max(128),
});

function requireTenantId(actor: AuthSessionContext): string {
  if (!actor.tenantId) {
    throw new HttpApiError(403, 'TENANT_REQUIRED', 'Təşkilat konteksti tapılmadı.');
  }
  return actor.tenantId;
}

/**
 * Returns ONLY the permissions allowed for this tenant:
 * (Active Plan Permissions) \ (Admin DENY Overrides)
 */
export async function getTenantAvailablePermissions(tenantId: string) {
  await bootstrapDatabase();

  const [sub, overrides] = await Promise.all([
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
      select: { permissionId: true },
    }),
  ]);

  if (!sub) return [];
  const denyIds = new Set(overrides.map((o) => o.permissionId));

  return sub.plan.permissions
    .filter((pp) => pp.permission.isActive && !denyIds.has(pp.permissionId))
    .map((pp) => ({
      id: pp.permission.id,
      moduleKey: pp.permission.moduleKey,
      moduleLabel: pp.permission.moduleLabel,
      screenKey: pp.permission.screenKey,
      screenLabel: pp.permission.screenLabel,
      actionKey: pp.permission.actionKey,
      actionLabel: pp.permission.actionLabel,
      code: pp.permission.code,
      isCustom: pp.permission.isCustom,
      sortOrder: pp.permission.sortOrder,
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

async function assertPermissionsAllowedForTenant(
  tenantId: string,
  requestedPermissionIds: string[]
): Promise<string[]> {
  if (requestedPermissionIds.length === 0) return [];
  const allowed = await getTenantAvailablePermissions(tenantId);
  const allowedSet = new Set(allowed.map((p) => p.id));

  const uniqueRequested = Array.from(new Set(requestedPermissionIds));
  const forbidden = uniqueRequested.filter((id) => !allowedSet.has(id));
  if (forbidden.length > 0) {
    throw new HttpApiError(
      403,
      'PERMISSION_OUT_OF_PLAN',
      'Aktiv planınıza daxil olmayan və ya məhdudlaşdırılmış icazə vəzifəyə verilə bilməz.'
    );
  }
  return uniqueRequested;
}

export async function listTenantRoles(actor: AuthSessionContext) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);

  const roles = await prisma.tenantRole.findMany({
    where: { tenantId },
    orderBy: { createdAt: 'desc' },
    include: {
      permissions: { include: { permission: { select: { id: true, code: true } } } },
      _count: { select: { users: true } },
    },
  });

  return roles.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    isActive: r.isActive,
    isSystem: r.isSystem,
    userCount: r._count.users,
    permissionIds: r.permissions.map((p) => p.permission.id),
    permissionCodes: r.permissions.map((p) => p.permission.code),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function getTenantRoleById(actor: AuthSessionContext, roleId: string) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);

  const role = await prisma.tenantRole.findFirst({
    where: { id: roleId, tenantId },
    include: {
      permissions: { include: { permission: { select: { id: true, code: true } } } },
      _count: { select: { users: true } },
    },
  });
  if (!role) {
    throw new HttpApiError(404, 'ROLE_NOT_FOUND', 'Vəzifə tapılmadı.');
  }

  return {
    id: role.id,
    name: role.name,
    description: role.description,
    isActive: role.isActive,
    isSystem: role.isSystem,
    userCount: role._count.users,
    permissionIds: role.permissions.map((p) => p.permission.id),
    permissionCodes: role.permissions.map((p) => p.permission.code),
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
  };
}

export async function createTenantRole(
  actor: AuthSessionContext,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);
  const input = tenantRoleCreateSchema.parse(rawInput);

  const dup = await prisma.tenantRole.findUnique({
    where: { tenantId_name: { tenantId, name: input.name } },
  });
  if (dup) {
    throw new HttpApiError(409, 'ROLE_NAME_EXISTS', 'Bu adda vəzifə artıq mövcuddur.');
  }

  const validPermIds = await assertPermissionsAllowedForTenant(tenantId, input.permissionIds);

  const created = await prisma.$transaction(async (tx) => {
    const role = await tx.tenantRole.create({
      data: {
        tenantId,
        name: input.name,
        description: input.description,
        isActive: true,
        isSystem: false,
      },
    });
    if (validPermIds.length > 0) {
      await tx.rolePermission.createMany({
        data: validPermIds.map((permissionId) => ({ roleId: role.id, permissionId })),
      });
    }
    return role;
  });

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'TENANT_ROLE_CREATED',
    entityType: 'TenantRole',
    entityId: created.id,
    after: { name: created.name, permissionCount: validPermIds.length },
    ipAddress: ip,
  });

  return getTenantRoleById(actor, created.id);
}

export async function updateTenantRole(
  actor: AuthSessionContext,
  roleId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);
  const existing = await prisma.tenantRole.findFirst({ where: { id: roleId, tenantId } });
  if (!existing) {
    throw new HttpApiError(404, 'ROLE_NOT_FOUND', 'Vəzifə tapılmadı.');
  }

  const input = tenantRoleUpdateSchema.parse(rawInput);
  if (input.name && input.name !== existing.name) {
    const dup = await prisma.tenantRole.findUnique({
      where: { tenantId_name: { tenantId, name: input.name } },
    });
    if (dup) {
      throw new HttpApiError(409, 'ROLE_NAME_EXISTS', 'Bu adda vəzifə artıq mövcuddur.');
    }
  }

  const validPermIds =
    input.permissionIds !== undefined
      ? await assertPermissionsAllowedForTenant(tenantId, input.permissionIds)
      : undefined;

  await prisma.$transaction(async (tx) => {
    await tx.tenantRole.update({
      where: { id: roleId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    if (validPermIds !== undefined) {
      await tx.rolePermission.deleteMany({ where: { roleId } });
      if (validPermIds.length > 0) {
        await tx.rolePermission.createMany({
          data: validPermIds.map((permissionId) => ({ roleId, permissionId })),
        });
      }
    }
  });

  await bumpTenantPermissionsVersion(tenantId);

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'TENANT_ROLE_UPDATED',
    entityType: 'TenantRole',
    entityId: roleId,
    before: { name: existing.name, isActive: existing.isActive },
    after: {
      name: input.name ?? existing.name,
      isActive: input.isActive ?? existing.isActive,
      permissionCount: validPermIds?.length,
    },
    ipAddress: ip,
  });

  return getTenantRoleById(actor, roleId);
}

export async function updateTenantRolePermissions(
  actor: AuthSessionContext,
  roleId: string,
  permissionIds: string[],
  ip?: string | null
) {
  return updateTenantRole(actor, roleId, { permissionIds }, ip);
}

export async function cloneTenantRole(
  actor: AuthSessionContext,
  roleId: string,
  ip?: string | null
) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);
  const source = await prisma.tenantRole.findFirst({
    where: { id: roleId, tenantId },
    include: { permissions: true },
  });
  if (!source) {
    throw new HttpApiError(404, 'ROLE_NOT_FOUND', 'Kopyalanacaq vəzifə tapılmadı.');
  }

  const allowed = await getTenantAvailablePermissions(tenantId);
  const allowedSet = new Set(allowed.map((p) => p.id));
  const keptPermIds = source.permissions
    .map((p) => p.permissionId)
    .filter((id) => allowedSet.has(id));

  let nameCandidate = `${source.name} (Kopya)`;
  const dup = await prisma.tenantRole.findUnique({
    where: { tenantId_name: { tenantId, name: nameCandidate } },
  });
  if (dup) {
    nameCandidate = `${source.name} (${Date.now().toString().slice(-4)})`;
  }

  const cloned = await prisma.$transaction(async (tx) => {
    const role = await tx.tenantRole.create({
      data: {
        tenantId,
        name: nameCandidate,
        description: source.description,
        isActive: true,
        isSystem: false,
      },
    });
    if (keptPermIds.length > 0) {
      await tx.rolePermission.createMany({
        data: keptPermIds.map((permissionId) => ({ roleId: role.id, permissionId })),
      });
    }
    return role;
  });

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'TENANT_ROLE_CLONED',
    entityType: 'TenantRole',
    entityId: cloned.id,
    before: { sourceRoleId: source.id },
    after: { name: cloned.name, permissionCount: keptPermIds.length },
    ipAddress: ip,
  });

  return getTenantRoleById(actor, cloned.id);
}

export async function deleteTenantRole(
  actor: AuthSessionContext,
  roleId: string,
  ip?: string | null
) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);
  const existing = await prisma.tenantRole.findFirst({
    where: { id: roleId, tenantId },
    include: { _count: { select: { users: true } } },
  });
  if (!existing) {
    throw new HttpApiError(404, 'ROLE_NOT_FOUND', 'Vəzifə tapılmadı.');
  }
  if (existing._count.users > 0) {
    throw new HttpApiError(
      409,
      'ROLE_IN_USE',
      `Bu vəzifəyə bağlı ${existing._count.users} istifadəçi var. Əvvəlcə onların vəzifəsini dəyişin.`
    );
  }

  await prisma.tenantRole.delete({ where: { id: roleId } });

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'TENANT_ROLE_DELETED',
    entityType: 'TenantRole',
    entityId: roleId,
    before: { name: existing.name },
    ipAddress: ip,
  });

  return { deleted: true };
}

export async function listTenantUsers(actor: AuthSessionContext) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);

  const users = await prisma.userAccount.findMany({
    where: { tenantId },
    orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
      title: true,
      tenantRoleId: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
      tenantRole: { select: { id: true, name: true } },
    },
  });

  return users.map((u) => ({
    ...u,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
  }));
}

export async function getTenantUserById(actor: AuthSessionContext, userId: string) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);

  const user = await prisma.userAccount.findFirst({
    where: { id: userId, tenantId },
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
      title: true,
      tenantRoleId: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
      tenantRole: { select: { id: true, name: true } },
    },
  });
  if (!user) {
    throw new HttpApiError(404, 'USER_NOT_FOUND', 'İstifadəçi tapılmadı.');
  }

  return {
    ...user,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function createTenantUser(
  actor: AuthSessionContext,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);
  const input = tenantUserCreateSchema.parse(rawInput);

  await assertTenantLimit(tenantId, 'users', 1);

  const [dupEmail, role] = await Promise.all([
    prisma.userAccount.findUnique({ where: { email: input.email } }),
    prisma.tenantRole.findFirst({
      where: { id: input.tenantRoleId, tenantId, isActive: true },
    }),
  ]);
  if (dupEmail) {
    throw new HttpApiError(409, 'EMAIL_EXISTS', 'Bu e-poçt ünvanı artıq mövcuddur.');
  }
  if (!role) {
    throw new HttpApiError(404, 'ROLE_NOT_FOUND', 'Seçilən vəzifə bu təşkilatda tapılmadı.');
  }

  const org = await prisma.organization.findFirst({
    where: { tenantId },
    select: { id: true, name: true },
  });
  const passwordHash = await hashPassword(input.password);

  const created = await prisma.userAccount.create({
    data: {
      tenantId,
      tenantRoleId: role.id,
      createdByUserId: actor.userId,
      fullName: input.fullName,
      email: input.email,
      passwordHash,
      role: 'User', // Never allow Admin to mint SuperAdmin or peer Admin
      title: input.title || role.name,
      organizationId: org?.id || actor.organizationId,
      organizationName: org?.name || actor.tenantName || '',
      websiteId: actor.websiteId,
      isActive: true,
    },
  });

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'TENANT_USER_CREATED',
    entityType: 'UserAccount',
    entityId: created.id,
    after: { email: created.email, fullName: created.fullName, roleName: role.name },
    ipAddress: ip,
  });

  return getTenantUserById(actor, created.id);
}

export async function updateTenantUser(
  actor: AuthSessionContext,
  userId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);
  const existing = await prisma.userAccount.findFirst({
    where: { id: userId, tenantId },
  });
  if (!existing) {
    throw new HttpApiError(404, 'USER_NOT_FOUND', 'İstifadəçi tapılmadı.');
  }

  const input = tenantUserUpdateSchema.parse(rawInput);

  if (existing.role === 'Admin' && input.isActive === false) {
    throw new HttpApiError(403, 'CANNOT_DEACTIVATE_ADMIN', 'Təşkilat Admini deaktiv edilə bilməz.');
  }
  if (input.tenantRoleId) {
    const role = await prisma.tenantRole.findFirst({
      where: { id: input.tenantRoleId, tenantId },
    });
    if (!role) {
      throw new HttpApiError(404, 'ROLE_NOT_FOUND', 'Seçilən vəzifə bu təşkilatda tapılmadı.');
    }
  }

  await prisma.userAccount.update({
    where: { id: existing.id },
    data: {
      ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.tenantRoleId !== undefined ? { tenantRoleId: input.tenantRoleId } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });

  if (input.isActive === false) {
    await prisma.authSession.updateMany({
      where: { userId: existing.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'TENANT_USER_UPDATED',
    entityType: 'UserAccount',
    entityId: existing.id,
    before: { fullName: existing.fullName, isActive: existing.isActive, tenantRoleId: existing.tenantRoleId },
    after: input,
    ipAddress: ip,
  });

  return getTenantUserById(actor, existing.id);
}

export async function resetTenantUserPassword(
  actor: AuthSessionContext,
  userId: string,
  rawInput: unknown,
  ip?: string | null
) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);
  const existing = await prisma.userAccount.findFirst({
    where: { id: userId, tenantId },
  });
  if (!existing) {
    throw new HttpApiError(404, 'USER_NOT_FOUND', 'İstifadəçi tapılmadı.');
  }
  if (existing.role === 'Admin' && existing.id !== actor.userId) {
    throw new HttpApiError(403, 'FORBIDDEN', 'Başqa Adminin şifrəsi dəyişdirilə bilməz.');
  }

  const input = resetPasswordSchema.parse(rawInput);
  const passwordHash = await hashPassword(input.newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.userAccount.update({
      where: { id: existing.id },
      data: { passwordHash },
    });
    await tx.authSession.updateMany({
      where: { userId: existing.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'TENANT_USER_PASSWORD_RESET',
    entityType: 'UserAccount',
    entityId: existing.id,
    after: { passwordChanged: true },
    ipAddress: ip,
  });

  return { ok: true };
}

export async function deleteTenantUser(
  actor: AuthSessionContext,
  userId: string,
  ip?: string | null
) {
  await bootstrapDatabase();
  const tenantId = requireTenantId(actor);
  const existing = await prisma.userAccount.findFirst({
    where: { id: userId, tenantId },
  });
  if (!existing) {
    throw new HttpApiError(404, 'USER_NOT_FOUND', 'İstifadəçi tapılmadı.');
  }
  if (existing.role === 'Admin') {
    throw new HttpApiError(403, 'CANNOT_DELETE_ADMIN', 'Təşkilat Admini silinə bilməz.');
  }

  await prisma.userAccount.delete({ where: { id: existing.id } });

  await writeAuditLog({
    tenantId,
    actorUserId: actor.userId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'TENANT_USER_DELETED',
    entityType: 'UserAccount',
    entityId: existing.id,
    before: { email: existing.email, fullName: existing.fullName },
    ipAddress: ip,
  });

  return { deleted: true };
}
