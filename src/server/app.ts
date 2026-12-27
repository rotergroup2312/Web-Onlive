import express from 'express';
import { createPackagesRouter } from './routes/packages';
import { createPageBlocksRouter } from './routes/pageBlocks';
import { createSiteModulesRouter } from './routes/siteModules';
import { createMediaLibraryRouter } from './routes/mediaLibrary';
import { createPlatformSettingsRouter } from './routes/platformSettings';
import { createAuthRouter } from './routes/auth';
import { createSuperAdminRouter } from './routes/superadmin';
import { createTenantRouter } from './routes/tenant';
import { createNotificationsRouter } from './routes/notifications';
import { sanitizedErrorHandler } from './security/middleware';

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'web-onlive-api' });
  });

  app.use('/api', createAuthRouter());
  app.use('/api', createSuperAdminRouter());
  app.use('/api', createTenantRouter());
  app.use('/api', createNotificationsRouter());
  app.use('/api', createPackagesRouter());
  app.use('/api', createPageBlocksRouter());
  app.use('/api', createSiteModulesRouter());
  app.use('/api', createMediaLibraryRouter());
  app.use('/api', createPlatformSettingsRouter());
  app.use('/api', sanitizedErrorHandler);

  return app;
}
