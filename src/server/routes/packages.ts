import fs from 'node:fs/promises';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import busboy from 'busboy';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { ASSETS_STORAGE_ROOT, ensureWebsiteInDb } from '../db/bootstrap';
import {
  HttpApiError,
  createRateLimiter,
  csrfProtection,
  getTenantContext,
  requireRolePermission,
} from '../security/middleware';
import { getTrustedSigningInfo } from '../security/signing';
import {
  estimateExportPackage,
  getExportSchedule,
  prepareExportFiles,
  updateExportSchedule,
} from '../services/exportService';
import {
  deleteScheduledBackup,
  getScheduledBackupFile,
  listScheduledBackups,
  restoreScheduledBackup,
  runWebsiteWeeklyBackup,
} from '../services/weeklyBackupService';
import {
  WEEKLY_BACKUP_CRON,
  getNextSundayAt03,
  listBackupLogs,
} from '../../lib/backup-scheduler';
import {
  analyzeUploadedPackage,
  enqueueImportApplyJob,
  getImportJobStatus,
  jobProgressEmitter,
  listThemeVersions,
  previewImportDiff,
  rollbackImportBackup,
  rollbackThemeVersion,
} from '../services/importService';
import {
  PACKAGE_SECTION_SCHEMA,
  THEME_TOKEN_SCHEMA,
} from '../../lib/package-schema/schemas';

const exportBodySchema = z.object({
  scope: z.enum(['theme-only', 'full']).default('full'),
  sections: z.array(PACKAGE_SECTION_SCHEMA).optional(),
  signPackage: z.boolean().default(true),
  sourceKind: z.enum(['backup', 'marketplace']).default('backup'),
});

const previewBodySchema = z.object({
  analysisId: z.string().min(1).max(120),
  sections: z.array(PACKAGE_SECTION_SCHEMA).optional(),
});

const applyBodySchema = z.object({
  analysisId: z.string().min(1).max(120),
  strategy: z.enum(['skip', 'overwrite', 'merge', 'rename']).default('merge'),
  clearMissing: z.boolean().default(false),
  sections: z.array(PACKAGE_SECTION_SCHEMA).optional(),
});

const scheduleBodySchema = z.object({
  enabled: z.boolean(),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  runHour: z.number().int().min(0).max(23).optional(),
  timezone: z.string().min(1).max(64).optional(),
  retentionCount: z.number().int().min(1).max(52).optional(),
  scope: z.enum(['theme-only', 'full']).optional(),
  sections: z.array(PACKAGE_SECTION_SCHEMA).optional(),
  signPackage: z.boolean().optional(),
});

const runNowBodySchema = z.object({
  scope: z.enum(['theme-only', 'full']).optional(),
  sections: z.array(PACKAGE_SECTION_SCHEMA).optional(),
  signPackage: z.boolean().optional(),
  retentionCount: z.number().int().min(1).max(52).optional(),
});

const publishThemeBodySchema = z.object({
  name: z.string().min(1).max(120),
  tokens: THEME_TOKEN_SCHEMA,
});

function parseMultipartUpload(
  req: import('express').Request,
  maxBytes = 25 * 1024 * 1024
): Promise<{ fileName: string; buffer: Buffer }> {
  return new Promise((resolve, reject) => {
    const contentType = req.header('content-type') || '';
    if (!contentType.includes('multipart/form-data')) {
      reject(
        new HttpApiError(
          400,
          'MULTIPART_REQUIRED',
          'Fayl multipart/form-data formatında göndərilməlidir'
        )
      );
      return;
    }

    let bb: ReturnType<typeof busboy>;
    try {
      bb = busboy({
        headers: req.headers,
        limits: {
          files: 1,
          fileSize: maxBytes,
        },
      });
    } catch {
      reject(new HttpApiError(400, 'INVALID_MULTIPART', 'Etibarsız upload sorğusu'));
      return;
    }

    let received = false;
    let fileName = 'package.weblive';
    const chunks: Buffer[] = [];
    let exceeded = false;

    bb.on('file', (_field, fileStream, info) => {
      received = true;
      fileName = info.filename || 'package.weblive';
      fileStream.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      fileStream.on('limit', () => {
        exceeded = true;
        fileStream.resume();
      });
    });

    bb.on('finish', () => {
      if (exceeded) {
        reject(
          new HttpApiError(
            413,
            'ARCHIVE_TOO_LARGE',
            'Paket ölçüsü maksimum 25MB limitini aşır'
          )
        );
        return;
      }
      if (!received) {
        reject(new HttpApiError(400, 'NO_FILE_UPLOADED', 'Heç bir fayl yüklənməyib'));
        return;
      }
      resolve({ fileName, buffer: Buffer.concat(chunks) });
    });

    bb.on('error', () => {
      reject(new HttpApiError(400, 'UPLOAD_PARSE_ERROR', 'Fayl oxuma xətası'));
    });

    req.pipe(bb);
  });
}

export function createPackagesRouter(): Router {
  const router = Router();
  const heavyLimiter = createRateLimiter(40, 60_000);
  const readLimiter = createRateLimiter(240, 60_000);

  router.use(csrfProtection);

  router.get(
    '/packages/signing-info',
    readLimiter,
    requireRolePermission('read'),
    (_req, res) => {
      res.json(getTrustedSigningInfo());
    }
  );

  router.post(
    '/packages/export/estimate',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const body = exportBodySchema.parse(req.body ?? {});
        const estimate = await estimateExportPackage(
          ctx,
          body.scope,
          body.sections
        );
        res.json(estimate);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/packages/export',
    heavyLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const body = exportBodySchema.parse(req.body ?? {});
        const prepared = await prepareExportFiles(ctx, body);

        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${prepared.fileName}"`
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Package-Filename', prepared.fileName);

        const archive = new ZipArchive({ zlib: { level: 6 } });
        archive.on('error', (err) => next(err));
        archive.pipe(res);
        for (const f of prepared.files) {
          archive.append(f.content, { name: f.name });
        }
        await archive.finalize();
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/packages/import/analyze',
    heavyLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const { fileName, buffer } = await parseMultipartUpload(req);
        const analysis = await analyzeUploadedPackage(ctx, fileName, buffer);
        res.json(analysis);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/packages/import/preview',
    readLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const body = previewBodySchema.parse(req.body ?? {});
        const preview = await previewImportDiff(
          ctx,
          body.analysisId,
          body.sections
        );
        res.json(preview);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/packages/import/apply',
    heavyLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const body = applyBodySchema.parse(req.body ?? {});
        const queued = await enqueueImportApplyJob(ctx, body);
        res.status(202).json(queued);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/packages/jobs/:jobId',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const status = await getImportJobStatus(ctx, req.params.jobId);
        res.json(status);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/packages/jobs/:jobId/stream',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const current = await getImportJobStatus(ctx, req.params.jobId);

        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();

        const sendEvent = (data: unknown) => {
          res.write(`data: ${JSON.stringify(data)}\n\n`);
        };

        sendEvent(current);
        if (current.status === 'COMPLETED' || current.status === 'FAILED') {
          res.end();
          return;
        }

        const listener = (payload: Record<string, unknown>) => {
          sendEvent(payload);
          if (payload.status === 'COMPLETED' || payload.status === 'FAILED') {
            jobProgressEmitter.off(req.params.jobId, listener);
            res.end();
          }
        };

        jobProgressEmitter.on(req.params.jobId, listener);
        req.on('close', () => {
          jobProgressEmitter.off(req.params.jobId, listener);
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/packages/import/rollback/:backupId',
    heavyLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const result = await rollbackImportBackup(ctx, req.params.backupId);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/packages/backups',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        await ensureWebsiteInDb(ctx);
        const backups = await prisma.importBackup.findMany({
          where: {
            tenantId: ctx.tenantId,
            websiteId: ctx.websiteId,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: 'desc' },
          take: 25,
        });
        res.json({
          backups: backups.map((b) => ({
            id: b.id,
            packageName: b.packageName,
            packageHash: b.packageHash,
            sections: JSON.parse(b.sectionsJson || '[]'),
            status: b.status,
            createdBy: b.createdBy,
            createdAt: b.createdAt.toISOString(),
            expiresAt: b.expiresAt.toISOString(),
            restoredAt: b.restoredAt?.toISOString() ?? null,
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/packages/themes/:websiteId/versions',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const data = await listThemeVersions(ctx, req.params.websiteId);
        res.json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/packages/themes/:websiteId/publish',
    heavyLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        await ensureWebsiteInDb(ctx);
        const body = publishThemeBodySchema.parse(req.body ?? {});
        const websiteId = req.params.websiteId;

        const site = await prisma.website.findFirst({
          where: { id: websiteId, organizationId: ctx.tenantId },
        });
        if (!site) {
          throw new HttpApiError(404, 'WEBSITE_NOT_FOUND', 'Sayt tapılmadı');
        }

        const created = await prisma.$transaction(async (tx) => {
          const agg = await tx.themeVersion.aggregate({
            where: { websiteId },
            _max: { versionNumber: true },
          });
          const nextVer = (agg._max.versionNumber ?? 0) + 1;

          await tx.themeVersion.updateMany({
            where: { websiteId, status: 'PUBLISHED' },
            data: { status: 'ARCHIVED' },
          });

          const themeVer = await tx.themeVersion.create({
            data: {
              tenantId: ctx.tenantId,
              websiteId,
              versionNumber: nextVer,
              name: body.name,
              data: JSON.stringify(body.tokens),
              status: 'PUBLISHED',
              source: 'MANUAL',
              createdBy: ctx.actorName,
              publishedAt: new Date(),
            },
          });

          await tx.website.update({
            where: { id: websiteId },
            data: { activeThemeVersionId: themeVer.id },
          });

          return themeVer;
        });

        res.json({
          id: created.id,
          versionNumber: created.versionNumber,
          name: created.name,
          status: created.status,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/packages/themes/:websiteId/rollback/:versionId',
    heavyLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const result = await rollbackThemeVersion(
          ctx,
          req.params.websiteId,
          req.params.versionId
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/packages/schedule',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const schedule = await getExportSchedule(ctx);
        res.json(schedule);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/packages/schedule',
    heavyLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const body = scheduleBodySchema.parse(req.body ?? {});
        const saved = await updateExportSchedule(ctx, body);
        res.json(saved);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/packages/schedule/run-now',
    heavyLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const body = runNowBodySchema.parse(req.body ?? {});
        const created = await runWebsiteWeeklyBackup(ctx, {
          trigger: 'MANUAL',
          scope: body.scope,
          sections: body.sections,
          signPackage: body.signPackage,
          retentionCount: body.retentionCount,
        });
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/packages/schedule/backups',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const backups = await listScheduledBackups(ctx);
        res.json({ backups });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/packages/schedule/backups/:backupId/download',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const { fileName, buffer } = await getScheduledBackupFile(
          ctx,
          req.params.backupId
        );
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${fileName}"`
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Package-Filename', fileName);
        res.send(buffer);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/packages/schedule/backups/:backupId/restore',
    heavyLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const result = await restoreScheduledBackup(ctx, req.params.backupId);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/packages/schedule/backups/:backupId',
    heavyLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const result = await deleteScheduledBackup(ctx, req.params.backupId);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/packages/backup-logs',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        await ensureWebsiteInDb(ctx);
        const logs = await listBackupLogs(ctx.tenantId, ctx.websiteId);
        res.json({
          cron: WEEKLY_BACKUP_CRON,
          nextSunday03At: getNextSundayAt03().toISOString(),
          logs,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/packages/audit',
    readLimiter,
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        await ensureWebsiteInDb(ctx);
        const logs = await prisma.packageAuditLog.findMany({
          where: {
            tenantId: ctx.tenantId,
            websiteId: ctx.websiteId,
          },
          orderBy: { createdAt: 'desc' },
          take: 40,
        });
        res.json({
          logs: logs.map((l) => ({
            id: l.id,
            actorName: l.actorName,
            actorRole: l.actorRole,
            action: l.action,
            packageHash: l.packageHash,
            sections: JSON.parse(l.sectionsJson || '[]'),
            result: l.result,
            details: l.details,
            createdAt: l.createdAt.toISOString(),
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/assets/:tenantId/:assetId', readLimiter, async (req, res, next) => {
    try {
      const { tenantId, assetId } = req.params;
      if (!/^[a-zA-Z0-9._-]+$/.test(tenantId) || !/^[a-zA-Z0-9._-]+$/.test(assetId)) {
        throw new HttpApiError(400, 'INVALID_ASSET_ID', 'Etibarsız media identifikatoru');
      }

      const asset = await prisma.assetRecord.findFirst({
        where: { id: assetId, tenantId },
      });
      if (!asset) {
        throw new HttpApiError(404, 'ASSET_NOT_FOUND', 'Media faylı tapılmadı');
      }

      const resolved = path.resolve(ASSETS_STORAGE_ROOT, asset.storagePath);
      const tenantRoot = path.resolve(ASSETS_STORAGE_ROOT, tenantId);
      if (!resolved.startsWith(tenantRoot + path.sep)) {
        throw new HttpApiError(403, 'ASSET_PATH_FORBIDDEN', 'Fayl yoluna icazə yoxdur');
      }

      const fileBuf = await fs.readFile(resolved);
      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'"
      );
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(fileBuf);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
