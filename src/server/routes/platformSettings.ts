import { Router, type Request } from 'express';
import {
  createRateLimiter,
  csrfProtection,
  type TenantRequestContext,
} from '../security/middleware';
import {
  requireSuperAdminSession,
  type AuthedRequest,
} from '../services/saasPermissionService';
import {
  clearPlatformSettingSecret,
  getPlatformSettingsOverview,
  savePlatformSetting,
  testPlatformSetting,
} from '../services/platformSettingsService';

function getVerifiedSuperAdminContext(req: Request): TenantRequestContext {
  const session = (req as AuthedRequest).authSession;
  return {
    tenantId: session?.tenantId || 'platform',
    websiteId: 'platform',
    actorName: session?.fullName || session?.email || 'SuperAdmin',
    actorRole: 'SuperAdmin',
  };
}

export function createPlatformSettingsRouter(): Router {
  const router = Router();
  const writeLimiter = createRateLimiter(30, 60_000);
  const testLimiter = createRateLimiter(20, 60_000);

  router.get('/platform-settings', requireSuperAdminSession, async (req, res, next) => {
    try {
      const ctx = getVerifiedSuperAdminContext(req);
      const overview = await getPlatformSettingsOverview(ctx);
      res.json(overview);
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/platform-settings/:providerKey',
    csrfProtection,
    writeLimiter,
    requireSuperAdminSession,
    async (req, res, next) => {
      try {
        const ctx = getVerifiedSuperAdminContext(req);
        const setting = await savePlatformSetting(ctx, req.params.providerKey, req.body);
        res.json({ setting });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/platform-settings/:providerKey/secret',
    csrfProtection,
    writeLimiter,
    requireSuperAdminSession,
    async (req, res, next) => {
      try {
        const ctx = getVerifiedSuperAdminContext(req);
        const setting = await clearPlatformSettingSecret(ctx, req.params.providerKey);
        res.json({ setting });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/platform-settings/:providerKey/test',
    csrfProtection,
    testLimiter,
    requireSuperAdminSession,
    async (req, res, next) => {
      try {
        const ctx = getVerifiedSuperAdminContext(req);
        const result = await testPlatformSetting(ctx, req.params.providerKey, req.body);
        res.json({ result });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
