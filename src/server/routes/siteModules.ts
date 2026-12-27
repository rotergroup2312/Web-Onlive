import busboy from 'busboy';
import { Router } from 'express';
import { z } from 'zod';
import {
  HttpApiError,
  createRateLimiter,
  csrfProtection,
  getTenantContext,
  requireRolePermission,
} from '../security/middleware';
import { MODULE_ZIP_LIMITS } from '../security/moduleZipGuard';
import { MODULE_SANDBOX_CSP } from '../../modules/site-modules/services/moduleSandbox';
import {
  assertModulePermission,
  buildSiteModulePreviewHtml,
  compileTypeScriptCode,
  createSiteModule,
  deleteSiteModule,
  getSiteModuleById,
  listSiteModules,
  listSiteModuleVersions,
  processUploadedModuleZip,
  rollbackSiteModuleVersion,
  updateSiteModule,
} from '../services/siteModulesService';

const compileTsBodySchema = z.object({
  tsCode: z.string().max(120 * 1024),
});

function parseMultipartZipUpload(
  req: import('express').Request,
  maxBytes = MODULE_ZIP_LIMITS.MAX_ARCHIVE_BYTES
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
        limits: { files: 1, fileSize: maxBytes },
      });
    } catch {
      reject(new HttpApiError(400, 'INVALID_MULTIPART', 'Etibarsız upload sorğusu'));
      return;
    }

    let fileName = 'module.zip';
    const chunks: Buffer[] = [];
    let hasFile = false;
    let fileTooLarge = false;

    bb.on('file', (_name, stream, info) => {
      hasFile = true;
      fileName = info.filename || 'module.zip';
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('limit', () => {
        fileTooLarge = true;
        stream.resume();
      });
    });

    bb.on('finish', () => {
      if (fileTooLarge) {
        reject(
          new HttpApiError(
            413,
            'ARCHIVE_TOO_LARGE',
            'ZIP faylı maksimum 10MB limitini aşır'
          )
        );
        return;
      }
      if (!hasFile || chunks.length === 0) {
        reject(
          new HttpApiError(400, 'NO_FILE_UPLOADED', 'Zəhmət olmasa .zip faylı seçin')
        );
        return;
      }
      resolve({ fileName, buffer: Buffer.concat(chunks) });
    });

    bb.on('error', () => {
      reject(
        new HttpApiError(400, 'UPLOAD_STREAM_ERROR', 'Fayl yükləməsi zamanı xəta baş verdi')
      );
    });

    req.pipe(bb);
  });
}

export function createSiteModulesRouter(): Router {
  const router = Router();
  const writeLimiter = createRateLimiter(60, 60_000);

  router.get(
    '/site-modules',
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const modules = await listSiteModules(ctx);
        res.json({ modules });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/site-modules/:id',
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const mod = await getSiteModuleById(ctx, req.params.id);
        res.json({ module: mod });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/site-modules/:id/versions',
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const versions = await listSiteModuleVersions(ctx, req.params.id);
        res.json({ versions });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/site-modules/:id/preview',
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const theme = req.query.theme === 'light' ? 'light' : 'dark';
        const html = await buildSiteModulePreviewHtml(ctx, req.params.id, theme);
        res.setHeader(
          'Content-Security-Policy',
          `sandbox allow-scripts; ${MODULE_SANDBOX_CSP}`
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/site-modules/compile-ts',
    csrfProtection,
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        assertModulePermission(ctx, 'upload');
        const body = compileTsBodySchema.parse(req.body);
        const result = await compileTypeScriptCode(body.tsCode);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/site-modules/upload-zip',
    csrfProtection,
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        assertModulePermission(ctx, 'upload');
        const { buffer } = await parseMultipartZipUpload(req);
        const result = await processUploadedModuleZip(ctx, buffer);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/site-modules',
    csrfProtection,
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const mod = await createSiteModule(ctx, req.body);
        res.status(201).json({ module: mod });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/site-modules/:id',
    csrfProtection,
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const mod = await updateSiteModule(ctx, req.params.id, req.body);
        res.json({ module: mod });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/site-modules/:id/rollback/:versionId',
    csrfProtection,
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const result = await rollbackSiteModuleVersion(
          ctx,
          req.params.id,
          req.params.versionId
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/site-modules/:id',
    csrfProtection,
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        await deleteSiteModule(ctx, req.params.id);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
