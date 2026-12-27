import type { Request } from 'express';
import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { sanitizeAuditJson } from './saasRules';

export interface WriteAuditInput {
  tenantId?: string | null;
  actorUserId?: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export function extractRequestMeta(req?: Request): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  if (!req) return { ipAddress: null, userAgent: null };
  const ip = (req.ip || req.socket?.remoteAddress || '').slice(0, 64) || null;
  const ua = (req.header('user-agent') || '').slice(0, 255) || null;
  return { ipAddress: ip, userAgent: ua };
}

export async function writeAuditLog(input: WriteAuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        tenantId: input.tenantId ?? null,
        actorUserId: input.actorUserId ?? null,
        actorName: input.actorName.slice(0, 120),
        actorRole: input.actorRole.slice(0, 40),
        action: input.action.slice(0, 80),
        entityType: input.entityType.slice(0, 80),
        entityId: input.entityId.slice(0, 120),
        beforeJson: sanitizeAuditJson(input.before),
        afterJson: sanitizeAuditJson(input.after),
        ipAddress: input.ipAddress ? input.ipAddress.slice(0, 64) : null,
        userAgent: input.userAgent ? input.userAgent.slice(0, 255) : null,
      },
    });
  } catch {
    // Non-fatal: audit failures should not crash core reads/writes
  }
}

export interface AuditQueryOptions {
  tenantId?: string | null;
  actorUserId?: string;
  action?: string;
  entityType?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export async function queryAuditLogs(options: AuditQueryOptions) {
  await bootstrapDatabase();

  const where: Record<string, unknown> = {};
  if (options.tenantId !== undefined) {
    where.tenantId = options.tenantId;
  }
  if (options.actorUserId) {
    where.actorUserId = options.actorUserId;
  }
  if (options.action) {
    where.action = options.action;
  }
  if (options.entityType) {
    where.entityType = options.entityType;
  }
  if (options.from || options.to) {
    const createdAt: Record<string, Date> = {};
    if (options.from) {
      const d = new Date(options.from);
      if (!Number.isNaN(d.getTime())) createdAt.gte = d;
    }
    if (options.to) {
      const d = new Date(options.to);
      if (!Number.isNaN(d.getTime())) createdAt.lte = d;
    }
    if (Object.keys(createdAt).length > 0) {
      where.createdAt = createdAt;
    }
  }

  const take = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const skip = Math.max(options.offset ?? 0, 0);

  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
      skip,
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
      },
    }),
    prisma.auditLog.count({ where }),
  ]);

  return {
    total,
    limit: take,
    offset: skip,
    items: items.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      tenantName: row.tenant?.name ?? null,
      actorUserId: row.actorUserId,
      actorName: row.actorName,
      actorRole: row.actorRole,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      before: row.beforeJson ? safeJsonParse(row.beforeJson) : null,
      after: row.afterJson ? safeJsonParse(row.afterJson) : null,
      ipAddress: row.ipAddress,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
