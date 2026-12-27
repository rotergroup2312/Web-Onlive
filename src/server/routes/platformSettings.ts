import { Router } from 'express';
import {
  createRateLimiter,
  csrfProtection,
  getTenantContext,
  requireSuperAdmin,
} from '../security/middleware';
import {
  clearPlatformSettingSecret,
  getPlatformSettingsOverview,
  savePlatformSetting,
  testPlatformSetting,
} from '../services/platformSettingsService';

export function createPlatformSettingsRouter(): Router {
  const router = Router();
  const writeLimiter = createRateLimiter(30, 60_000);
  const testLimiter = createRateLimiter(20, 60_000);

  router.get('/platform-settings', requireSuperAdmin, async (req, res, next) => {
    try {
      const ctx = getTenantContext(req);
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
    requireSuperAdmin,
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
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
    requireSuperAdmin,
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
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
    requireSuperAdmin,
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const result = await testPlatformSetting(ctx, req.params.providerKey, req.body);
        res.json({ result });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
