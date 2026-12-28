import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { createApiApp } from './src/server/app';
import { bootstrapDatabase } from './src/server/db/bootstrap';
import { startBackupScheduler } from './src/lib/backup-scheduler';
import { startSubscriptionLifecycleScheduler } from './src/server/services/subscriptionScheduler';
import { startCrmWorker } from './src/server/services/crm/leadQueueService';
import { loadCrmRuntimeSettingsFromDb } from './src/server/services/platformSettingsService';

const IS_PROD = process.env.NODE_ENV === 'production';
const APP_FALLBACK_PORT = Number(process.env.DEFAULT_APP_PORT || 3000);
const PORT = IS_PROD
  ? Number(
      process.env.PORT && process.env.PORT !== process.env.NGINX_PORT
        ? process.env.PORT
        : APP_FALLBACK_PORT
    )
  : APP_FALLBACK_PORT;

async function startServer() {
  await bootstrapDatabase();
  await loadCrmRuntimeSettingsFromDb();
  const schedInfo = startBackupScheduler();
  startSubscriptionLifecycleScheduler();
  startCrmWorker();
  console.log(
    `[Web Onlive] Weekly backup scheduler active (${schedInfo.cron}, next Sunday 03:00: ${schedInfo.nextSunday03At})`
  );

  const app = createApiApp();

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', async (_req, res) => {
      const indexHtml = await fs.readFile(path.join(distDir, 'index.html'), 'utf8');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(indexHtml);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Web Onlive] Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Web Onlive] Failed to start server:', err);
  process.exit(1);
});
