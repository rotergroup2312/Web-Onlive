import { Router } from 'express';
import { z } from 'zod';
import {
  createRateLimiter,
  csrfProtection,
} from '../security/middleware';
import {
  getAuthSession,
  requireAuthSession,
  requireSaasPermission,
  requireTenantMember,
  requireWritableSubscription,
} from '../services/saasPermissionService';
import {
  cloneTenantRole,
  createTenantRole,
  createTenantUser,
  deleteTenantRole,
  deleteTenantUser,
  getTenantAvailablePermissions,
  getTenantRoleById,
  getTenantUserById,
  listTenantRoles,
  listTenantUsers,
  resetTenantUserPassword,
  updateTenantRole,
  updateTenantRolePermissions,
  updateTenantUser,
} from '../services/tenantWorkspaceService';
import {
  createTenantOrganization,
  createTenantWebsite,
  deleteTenantOrganization,
  deleteTenantWebsite,
  listTenantOrganizations,
  updateTenantOrganization,
  updateTenantWebsite,
} from '../services/tenantOrgService';
import { extractRequestMeta, queryAuditLogs } from '../services/auditService';

export function createTenantRouter(): Router {
  const router = Router();
  const writeLimiter = createRateLimiter(60, 60_000);

  // Strict session-derived tenant isolation on every /tenant route
  router.use('/tenant', requireAuthSession, requireTenantMember);

  // --- Subscription & Usage ---
  router.get(
    '/tenant/subscription',
    requireSaasPermission('admin:subscription:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        res.json({
          subscription: actor.subscription,
          permissionsVersion: actor.permissionsVersion,
          deniedOverrideCodes: actor.deniedOverrideCodes,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Available Permissions (Plan \ Admin DENY) ---
  router.get(
    '/tenant/available-permissions',
    requireSaasPermission('admin:roles:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const items = actor.tenantId
          ? await getTenantAvailablePermissions(actor.tenantId)
          : [];
        res.json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Tenant Roles ---
  router.get(
    '/tenant/roles',
    requireSaasPermission('admin:roles:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const items = await listTenantRoles(actor);
        res.json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/tenant/roles/:roleId',
    requireSaasPermission('admin:roles:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const role = await getTenantRoleById(actor, req.params.roleId);
        res.json({ role });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/tenant/roles',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('admin:roles:create'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const role = await createTenantRole(actor, req.body, ipAddress);
        res.status(201).json({ role });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/tenant/roles/:roleId',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('admin:roles:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const role = await updateTenantRole(actor, req.params.roleId, req.body, ipAddress);
        res.json({ role });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/tenant/roles/:roleId/permissions',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('admin:roles:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const { permissionIds } = z
          .object({ permissionIds: z.array(z.string().min(1)) })
          .parse(req.body);
        const role = await updateTenantRolePermissions(
          actor,
          req.params.roleId,
          permissionIds,
          ipAddress
        );
        res.json({ role });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/tenant/roles/:roleId/clone',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('admin:roles:custom:clone'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const role = await cloneTenantRole(actor, req.params.roleId, ipAddress);
        res.status(201).json({ role });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/tenant/roles/:roleId',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('admin:roles:delete'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const result = await deleteTenantRole(actor, req.params.roleId, ipAddress);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Tenant Users ---
  router.get(
    '/tenant/users',
    requireSaasPermission('admin:users:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const items = await listTenantUsers(actor);
        res.json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/tenant/users/:userId',
    requireSaasPermission('admin:users:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const user = await getTenantUserById(actor, req.params.userId);
        res.json({ user });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/tenant/users',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('admin:users:create'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const user = await createTenantUser(actor, req.body, ipAddress);
        res.status(201).json({ user });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/tenant/users/:userId',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('admin:users:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const user = await updateTenantUser(actor, req.params.userId, req.body, ipAddress);
        res.json({ user });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/tenant/users/:userId/status',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('admin:users:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
        const user = await updateTenantUser(actor, req.params.userId, { isActive }, ipAddress);
        res.json({ user });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/tenant/users/:userId/reset-password',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('admin:users:custom:reset_password'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const result = await resetTenantUserPassword(
          actor,
          req.params.userId,
          req.body,
          ipAddress
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/tenant/users/:userId',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('admin:users:delete'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const result = await deleteTenantUser(actor, req.params.userId, ipAddress);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Tenant Audit Logs (strictly scoped to session tenantId) ---
  router.get(
    '/tenant/audit-logs',
    requireSaasPermission('admin:audit_logs:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const result = await queryAuditLogs({
          tenantId: actor.tenantId,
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
    }
  );

  // --- Organizations & Websites (strictly tenant-isolated with plan limits) ---
  router.get('/tenant/organizations', async (req, res, next) => {
    try {
      const actor = getAuthSession(req);
      const data = await listTenantOrganizations(actor);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/tenant/organizations',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('site:organizations:create'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const result = await createTenantOrganization(actor, req.body, ipAddress);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/tenant/organizations/:orgId',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('site:organizations:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const result = await updateTenantOrganization(actor, req.params.orgId, req.body, ipAddress);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/tenant/organizations/:orgId',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('site:organizations:delete'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const result = await deleteTenantOrganization(actor, req.params.orgId, ipAddress);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/tenant/websites',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('site:websites:create'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const result = await createTenantWebsite(actor, req.body, ipAddress);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/tenant/websites/:siteId',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('site:websites:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const result = await updateTenantWebsite(actor, req.params.siteId, req.body, ipAddress);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/tenant/websites/:siteId',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('site:websites:delete'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const result = await deleteTenantWebsite(actor, req.params.siteId, ipAddress);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
