import { Router } from 'express';
import { z } from 'zod';
import {
  createRateLimiter,
  csrfProtection,
} from '../security/middleware';
import {
  getAuthSession,
  requireSuperAdminSession,
} from '../services/saasPermissionService';
import {
  createPermissionEntry,
  assignTenantPlan,
  createTenantWithAdmin,
  extendTenantSubscription,
  getTenantDetail,
  listPermissionCatalog,
  listTenantsOverview,
  removeTenantOverride,
  resumeTenantSubscription,
  setTenantOverrides,
  suspendTenantSubscription,
  togglePermissionEntry,
  updatePermissionEntry,
} from '../services/tenantAdminService';
import {
  clonePlan,
  createPlan,
  getPlanById,
  listPlans,
  togglePlanStatus,
  updatePlan,
  updatePlanPermissions,
} from '../services/planService';
import { extractRequestMeta, queryAuditLogs } from '../services/auditService';
import { runSubscriptionLifecycleCheck } from '../services/subscriptionScheduler';
import { prisma } from '../db/prisma';
import { writeAuditLog } from '../services/auditService';

export function createSuperAdminRouter(): Router {
  const router = Router();
  const writeLimiter = createRateLimiter(60, 60_000);

  // Every route under /superadmin requires verified SuperAdmin session
  router.use('/superadmin', requireSuperAdminSession);

  // --- Permission Catalog (Dynamic) ---
  router.get('/superadmin/permissions', async (req, res, next) => {
    try {
      const includeInactive = req.query.includeInactive !== 'false';
      const items = await listPermissionCatalog(includeInactive);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/superadmin/permissions',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const item = await createPermissionEntry(actor, req.body, ipAddress);
        res.status(201).json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/superadmin/permissions/:id',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const item = await updatePermissionEntry(actor, req.params.id, req.body, ipAddress);
        res.json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/superadmin/permissions/:id/toggle',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
        const item = await togglePermissionEntry(actor, req.params.id, isActive, ipAddress);
        res.json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Subscription Plans ---
  router.get('/superadmin/plans', async (req, res, next) => {
    try {
      const includeInactive = req.query.includeInactive !== 'false';
      const items = await listPlans(includeInactive);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.get('/superadmin/plans/:id', async (req, res, next) => {
    try {
      const plan = await getPlanById(req.params.id);
      res.json({ plan });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/superadmin/plans',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const plan = await createPlan(actor, req.body, ipAddress);
        res.status(201).json({ plan });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/superadmin/plans/:id',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const plan = await updatePlan(actor, req.params.id, req.body, ipAddress);
        res.json({ plan });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/superadmin/plans/:id/clone',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const plan = await clonePlan(actor, req.params.id, ipAddress);
        res.status(201).json({ plan });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/superadmin/plans/:id/status',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
        const plan = await togglePlanStatus(actor, req.params.id, isActive, ipAddress);
        res.json({ plan });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/superadmin/plans/:id/permissions',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const plan = await updatePlanPermissions(actor, req.params.id, req.body, ipAddress);
        res.json({ plan });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Tenants & Admin Subscriptions ---
  router.get('/superadmin/tenants', async (_req, res, next) => {
    try {
      const items = await listTenantsOverview();
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.get('/superadmin/tenants/:tenantId', async (req, res, next) => {
    try {
      const tenant = await getTenantDetail(req.params.tenantId);
      res.json({ tenant });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/superadmin/tenants',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const tenant = await createTenantWithAdmin(actor, req.body, ipAddress);
        res.status(201).json({ tenant });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/superadmin/tenants/:tenantId/status',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const { status } = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) }).parse(req.body);
        const tenant = await prisma.tenant.update({
          where: { id: req.params.tenantId },
          data: { status, permissionsVersion: { increment: 1 } },
        });
        await writeAuditLog({
          tenantId: tenant.id,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: status === 'SUSPENDED' ? 'TENANT_SUSPENDED' : 'TENANT_ACTIVATED',
          entityType: 'Tenant',
          entityId: tenant.id,
          after: { status },
          ipAddress,
        });
        const detail = await getTenantDetail(tenant.id);
        res.json({ tenant: detail });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/superadmin/tenants/:tenantId/subscription',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const tenant = await assignTenantPlan(actor, req.params.tenantId, req.body, ipAddress);
        res.json({ tenant });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/superadmin/tenants/:tenantId/subscription/extend',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const tenant = await extendTenantSubscription(
          actor,
          req.params.tenantId,
          req.body,
          ipAddress
        );
        res.json({ tenant });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/superadmin/tenants/:tenantId/subscription/suspend',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const tenant = await suspendTenantSubscription(
          actor,
          req.params.tenantId,
          req.body,
          ipAddress
        );
        res.json({ tenant });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/superadmin/tenants/:tenantId/subscription/resume',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const tenant = await resumeTenantSubscription(
          actor,
          req.params.tenantId,
          ipAddress
        );
        res.json({ tenant });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Per-Admin DENY Permission Overrides ---
  router.get('/superadmin/tenants/:tenantId/overrides', async (req, res, next) => {
    try {
      const tenant = await getTenantDetail(req.params.tenantId);
      res.json({ overrides: tenant.overrides });
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/superadmin/tenants/:tenantId/overrides',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const tenant = await setTenantOverrides(actor, req.params.tenantId, req.body, ipAddress);
        res.json({ tenant });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/superadmin/tenants/:tenantId/overrides/:permissionId',
    csrfProtection,
    writeLimiter,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const tenant = await removeTenantOverride(
          actor,
          req.params.tenantId,
          req.params.permissionId,
          ipAddress
        );
        res.json({ tenant });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Global Audit Logs ---
  router.get('/superadmin/audit-logs', async (req, res, next) => {
    try {
      const result = await queryAuditLogs({
        tenantId:
          typeof req.query.tenantId === 'string' && req.query.tenantId
            ? req.query.tenantId
            : undefined,
        actorUserId:
          typeof req.query.actorUserId === 'string' ? req.query.actorUserId : undefined,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
        entityType:
          typeof req.query.entityType === 'string' ? req.query.entityType : undefined,
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
        limit: Number(req.query.limit) || 50,
        offset: Number(req.query.offset) || 0,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- Trigger expiration notification check manually ---
  router.post(
    '/superadmin/notifications/run-check',
    csrfProtection,
    writeLimiter,
    async (_req, res, next) => {
      try {
        const summary = await runSubscriptionLifecycleCheck();
        res.json(summary);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
