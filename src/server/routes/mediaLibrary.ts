import busboy from 'busboy';
import { Router } from 'express';
import { MEDIA_UPLOAD_LIMITS } from '../../modules/media-library/services/mediaValidation';
import {
  HttpApiError,
  createRateLimiter,
  csrfProtection,
  getTenantContext,
  requireRolePermission,
} from '../security/middleware';
import {
  assertMediaPermission,
  createMediaItem,
  deleteMediaItem,
  listMediaItems,
  processUploadedMediaFile,
  updateMediaItem,
} from '../services/mediaLibraryService';

function parseMultipartMediaUpload(
  req: import('express').Request,
  maxBytes = MEDIA_UPLOAD_LIMITS.MAX_FILE_BYTES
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

    let fileName = 'media-file';
    const chunks: Buffer[] = [];
    let hasFile = false;
    let fileTooLarge = false;

    bb.on('file', (_name, stream, info) => {
      hasFile = true;
      fileName = info.filename || 'media-file';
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
            'FILE_TOO_LARGE',
            'Fayl ölçüsü maksimum 10MB limitini aşır'
          )
        );
        return;
      }
      if (!hasFile || chunks.length === 0) {
        reject(
          new HttpApiError(400, 'NO_FILE_UPLOADED', 'Zəhmət olmasa yükləmək üçün fayl seçin')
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

export function createMediaLibraryRouter(): Router {
  const router = Router();
  const writeLimiter = createRateLimiter(60, 60_000);

  router.get(
    '/media-library',
    requireRolePermission('read'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const items = await listMediaItems(ctx);
        res.json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/media-library/upload',
    csrfProtection,
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        assertMediaPermission(ctx, 'upload');
        const { fileName, buffer } = await parseMultipartMediaUpload(req);
        const result = await processUploadedMediaFile(ctx, fileName, buffer);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/media-library',
    csrfProtection,
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const item = await createMediaItem(ctx, req.body);
        res.status(201).json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/media-library/:id',
    csrfProtection,
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        const item = await updateMediaItem(ctx, req.params.id, req.body);
        res.json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/media-library/:id',
    csrfProtection,
    writeLimiter,
    requireRolePermission('write'),
    async (req, res, next) => {
      try {
        const ctx = getTenantContext(req);
        await deleteMediaItem(ctx, req.params.id);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
