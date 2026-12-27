import { Router } from 'express';
import {
  HttpApiError,
  createRateLimiter,
  csrfProtection,
  getTenantContext,
  requireRolePermission,
} from '../security/middleware';
import {
  EDITOR_BLOCKS_PAYLOAD_SCHEMA,
  getLatestPublishedSite,
  getWebsitePageBlocks,
  getWebsitePublishStatus,
  publishWebsiteSite,
  saveWebsitePageBlocks,
} from '../services/pageBlocksService';

export function createPageBlocksRouter(): Router {
  const router = Router();
  const readLimiter = createRateLimiter(120, 60_000);
  const writeLimiter = createRateLimiter(60, 60_000);

  router.use('/page-blocks', csrfProtection);

  router.get(
    '/page-blocks',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const [blocks, publishStatus] = await Promise.all([
          getWebsitePageBlocks(ctx),
          getWebsitePublishStatus(ctx),
        ]);
        res.json({ blocks, publishStatus });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/page-blocks',
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const parsed = EDITOR_BLOCKS_PAYLOAD_SCHEMA.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpApiError(
            400,
            'INVALID_PAGE_BLOCKS',
            parsed.error.issues[0]?.message || 'Blok məlumatları etibarsızdır'
          );
        }
        const result = await saveWebsitePageBlocks(ctx, parsed.data.blocks);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/page-blocks/publish-status',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const status = await getWebsitePublishStatus(ctx);
        res.json(status);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/page-blocks/publish',
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const parsed = EDITOR_BLOCKS_PAYLOAD_SCHEMA.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpApiError(
            400,
            'INVALID_PAGE_BLOCKS',
            parsed.error.issues[0]?.message || 'Yayımlanacaq bloklar etibarsızdır'
          );
        }
        const result = await publishWebsiteSite(ctx, parsed.data.blocks);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/page-blocks/published',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const published = await getLatestPublishedSite(ctx);
        if (!published) {
          throw new HttpApiError(
            404,
            'SITE_NOT_PUBLISHED',
            'Bu sayt hələ yayımlanmayıb'
          );
        }
        res.json(published);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
