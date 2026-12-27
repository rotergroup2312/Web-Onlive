import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import { hasPermission } from '../../lib/rbac/permissions';
import type { Role } from '../../lib/rbac/types';
import {
  formatMediaBytes,
  getMediaFileExtension,
  MEDIA_UPLOAD_LIMITS,
  validateMediaLinkUrl,
} from '../../modules/media-library/services/mediaValidation';
import type {
  MediaFileUploadResult,
  MediaItemStatus,
  MediaLibraryItemDto,
  MediaSourceType,
} from '../../modules/media-library/types';
import { ASSETS_STORAGE_ROOT, ensureWebsiteInDb } from '../db/bootstrap';
import { prisma } from '../db/prisma';
import { HttpApiError, type TenantRequestContext } from '../security/middleware';
import { sanitizeSvgBuffer } from '../security/sanitizer';
import { sha256Hex } from '../security/signing';
import { safeFetchExternalAsset } from '../security/ssrf';

const EXT_ALLOWED_MIMES: Record<string, string[]> = {
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'],
  '.gif': ['image/gif'],
  '.svg': ['image/svg+xml'],
  '.pdf': ['application/pdf'],
  '.woff2': ['font/woff2', 'application/font-woff2'],
};

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'application/pdf': '.pdf',
  'font/woff2': '.woff2',
  'application/font-woff2': '.woff2',
};

export const MEDIA_ITEM_PAYLOAD_SCHEMA = z.object({
  title: z.string().trim().min(2, 'Ad sahəsi ən azı 2 simvol olmalıdır').max(180),
  subtitle: z.string().trim().max(400).optional().default(''),
  category: z.string().trim().min(1).max(80).default('Banner'),
  status: z.enum(['active', 'pending', 'completed', 'draft']).default('active'),
  sourceType: z.enum(['upload', 'link']).default('upload'),
  url: z.string().trim().max(2048).optional().default(''),
  assetId: z.string().trim().max(180).nullable().optional().default(null),
  fileName: z.string().trim().max(260).nullable().optional().default(null),
  mimeType: z.string().trim().max(120).nullable().optional().default(null),
  sizeBytes: z.number().int().nonnegative().nullable().optional().default(null),
  notes: z.string().trim().max(4000).optional().default(''),
  fetchToServer: z.boolean().optional().default(false),
});

export type MediaItemMutationInput = z.infer<typeof MEDIA_ITEM_PAYLOAD_SCHEMA>;

export function assertMediaPermission(
  ctx: TenantRequestContext,
  action: 'view' | 'create' | 'edit' | 'delete' | 'upload'
): void {
  const role = ctx.actorRole as Role;
  if (action === 'view') {
    if (!hasPermission(role, 'site:view')) {
      throw new HttpApiError(403, 'FORBIDDEN', 'Media kitabxanasına baxış icazəniz yoxdur.');
    }
    return;
  }
  if (action === 'create') {
    if (role !== 'SuperAdmin' && !hasPermission(role, 'site:create')) {
      throw new HttpApiError(403, 'FORBIDDEN', 'Yeni media faylı əlavə etmək üçün icazəniz yoxdur.');
    }
    return;
  }
  if (action === 'upload') {
    if (
      role !== 'SuperAdmin' &&
      !hasPermission(role, 'site:create') &&
      !hasPermission(role, 'site:edit')
    ) {
      throw new HttpApiError(403, 'FORBIDDEN', 'Fayl yükləmək üçün icazəniz yoxdur.');
    }
    return;
  }
  if (action === 'delete') {
    if (role !== 'SuperAdmin' && !hasPermission(role, 'site:delete')) {
      throw new HttpApiError(403, 'FORBIDDEN', 'Media faylını silmək üçün icazəniz yoxdur.');
    }
    return;
  }
  if (role !== 'SuperAdmin' && !hasPermission(role, 'site:edit')) {
    throw new HttpApiError(403, 'FORBIDDEN', 'Media faylını redaktə etmək üçün icazəniz yoxdur.');
  }
}

function mapMediaRecord(row: {
  id: string;
  externalId: string;
  tenantId: string;
  websiteId: string;
  title: string;
  subtitle: string;
  category: string;
  status: string;
  sourceType: string;
  url: string;
  assetId: string | null;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  notes: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}): MediaLibraryItemDto {
  return {
    id: row.id,
    externalId: row.externalId,
    organizationId: row.tenantId,
    websiteId: row.websiteId,
    title: row.title,
    subtitle: row.subtitle,
    category: row.category,
    status: row.status as MediaItemStatus,
    sourceType: row.sourceType === 'link' ? 'link' : 'upload',
    url: row.url,
    assetId: row.assetId,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    notes: row.notes,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function hasDangerousPolyglotHeader(buf: Buffer): boolean {
  if (buf.length >= 2 && buf.subarray(0, 2).toString('latin1') === 'MZ') return true;
  if (buf.length >= 4 && buf.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) {
    return true;
  }
  const head = buf.subarray(0, 512).toString('latin1').toLowerCase();
  if (head.includes('<?php')) return true;
  return false;
}

async function verifyAndSanitizeMediaBuffer(
  fileName: string,
  ext: string,
  rawBuf: Buffer
): Promise<{ buffer: Buffer; mimeType: string; ext: string }> {
  if (rawBuf.length === 0) {
    throw new HttpApiError(400, 'EMPTY_FILE', 'Yüklənmiş fayl boşdur.');
  }
  if (rawBuf.length > MEDIA_UPLOAD_LIMITS.MAX_FILE_BYTES) {
    throw new HttpApiError(413, 'FILE_TOO_LARGE', 'Fayl ölçüsü maksimum 10MB limitini aşır.');
  }
  if (!EXT_ALLOWED_MIMES[ext]) {
    throw new HttpApiError(
      400,
      'DISALLOWED_FILE_TYPE',
      `İcazə verilməyən fayl formatı (${ext || 'naməlum'}). İcazəli: png, jpg, webp, gif, svg, pdf, woff2`
    );
  }
  if (hasDangerousPolyglotHeader(rawBuf)) {
    throw new HttpApiError(400, 'UNSAFE_FILE_HEADER', 'Fayl başlığı təhlükəsizlik yoxlamasından keçmədi.');
  }

  if (ext === '.svg') {
    const headText = rawBuf.subarray(0, 1024).toString('utf8').toLowerCase();
    if (headText.includes('<script')) {
      throw new HttpApiError(400, 'UNSAFE_SVG', 'SVG faylında icazə verilməyən skript aşkar edildi.');
    }
    const cleanSvg = sanitizeSvgBuffer(rawBuf);
    return { buffer: cleanSvg, mimeType: 'image/svg+xml', ext: '.svg' };
  }

  if (ext === '.woff2') {
    if (rawBuf.length < 4 || rawBuf.subarray(0, 4).toString('ascii') !== 'wOF2') {
      throw new HttpApiError(400, 'INVALID_MAGIC_BYTES', 'WOFF2 fayl imzası uyğunsuzluğu.');
    }
    return { buffer: rawBuf, mimeType: 'font/woff2', ext: '.woff2' };
  }

  const detected = await fileTypeFromBuffer(rawBuf);
  const expected = EXT_ALLOWED_MIMES[ext] ?? [];
  if (!detected || !expected.includes(detected.mime)) {
    throw new HttpApiError(
      400,
      'INVALID_MAGIC_BYTES',
      `Fayl məzmunu (${detected?.mime ?? 'naməlum'}) seçilmiş ${ext} uzantısı ilə uyğun gəlmir: ${fileName}`
    );
  }

  // Also reject embedded <script> signatures inside image binaries
  if (detected.mime.startsWith('image/')) {
    const headLatin = rawBuf.subarray(0, 512).toString('latin1').toLowerCase();
    if (headLatin.includes('<script')) {
      throw new HttpApiError(400, 'POLYGLOT_REJECTED', 'Şəkil faylında təhlükəli məzmun aşkar edildi.');
    }
  }

  return { buffer: rawBuf, mimeType: detected.mime, ext };
}

async function persistValidatedAssetBuffer(
  ctx: TenantRequestContext,
  cleanName: string,
  ext: string,
  mimeType: string,
  buffer: Buffer,
  originalUrlOverride?: string
): Promise<MediaFileUploadResult> {
  const assetId = `media-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const tenantDir = path.resolve(ASSETS_STORAGE_ROOT, ctx.tenantId);
  await fs.mkdir(tenantDir, { recursive: true });

  const relPath = path.join(ctx.tenantId, `${assetId}${ext}`);
  const fullPath = path.resolve(ASSETS_STORAGE_ROOT, relPath);
  if (!fullPath.startsWith(tenantDir + path.sep)) {
    throw new HttpApiError(400, 'INVALID_STORAGE_PATH', 'Yanlış fayl saxlama yolu.');
  }

  await fs.writeFile(fullPath, buffer);
  const sha256 = sha256Hex(buffer);
  const serveUrl = `/api/assets/${ctx.tenantId}/${assetId}`;

  await prisma.assetRecord.create({
    data: {
      id: assetId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      externalId: assetId,
      originalUrl: originalUrlOverride || serveUrl,
      storagePath: relPath,
      mimeType,
      ext,
      sizeBytes: buffer.length,
      sha256,
    },
  });

  return {
    assetId,
    url: serveUrl,
    fileName: cleanName,
    mimeType,
    ext,
    sizeBytes: buffer.length,
    sha256,
  };
}

export async function processUploadedMediaFile(
  ctx: TenantRequestContext,
  rawFileName: string,
  buffer: Buffer
): Promise<MediaFileUploadResult> {
  await ensureWebsiteInDb(ctx);
  assertMediaPermission(ctx, 'upload');

  const baseName = path.basename(rawFileName || 'media-file').replace(/[^\w.\-() ]+/g, '_');
  const ext = getMediaFileExtension(baseName);
  const verified = await verifyAndSanitizeMediaBuffer(baseName, ext, buffer);

  return persistValidatedAssetBuffer(
    ctx,
    baseName,
    verified.ext,
    verified.mimeType,
    verified.buffer
  );
}

export async function ensureBaselineMediaItems(
  ctx: TenantRequestContext
): Promise<void> {
  await ensureWebsiteInDb(ctx);

  const count = await prisma.mediaLibraryItem.count({
    where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
  });
  if (count > 0) return;

  const alreadySeeded = await prisma.packageAuditLog.findFirst({
    where: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      action: 'MEDIA_LIBRARY_SEEDED',
    },
    select: { id: true },
  });
  if (alreadySeeded) return;

  const existingAssets = await prisma.assetRecord.findMany({
    where: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      externalId: { in: ['hero-banner', 'brand-logo'] },
    },
  });
  const heroAsset = existingAssets.find((a) => a.externalId === 'hero-banner');
  const logoAsset = existingAssets.find((a) => a.externalId === 'brand-logo');

  await prisma.$transaction(async (tx) => {
    await tx.mediaLibraryItem.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        externalId: 'md-1',
        title: 'hero-kampaniya-yaz.webp',
        subtitle: '1920×1080 · 214 KB',
        category: 'Banner',
        status: 'active',
        sourceType: 'upload',
        url: heroAsset ? `/api/assets/${ctx.tenantId}/${heroAsset.id}` : '',
        assetId: heroAsset?.id ?? null,
        fileName: 'hero-kampaniya-yaz.webp',
        mimeType: heroAsset?.mimeType ?? 'image/png',
        sizeBytes: heroAsset?.sizeBytes ?? 219136,
        notes: '',
        createdBy: 'Sistem',
        updatedAt: new Date('2025-05-24T10:30:00Z'),
      },
    });

    await tx.mediaLibraryItem.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        externalId: 'md-2',
        title: 'brend-loqo-dark.svg',
        subtitle: 'Vektor loqo · 18 KB',
        category: 'Loqo',
        status: 'active',
        sourceType: 'upload',
        url: logoAsset ? `/api/assets/${ctx.tenantId}/${logoAsset.id}` : '',
        assetId: logoAsset?.id ?? null,
        fileName: 'brend-loqo-dark.svg',
        mimeType: logoAsset?.mimeType ?? 'image/svg+xml',
        sizeBytes: logoAsset?.sizeBytes ?? 18432,
        notes: '',
        createdBy: 'Sistem',
        updatedAt: new Date('2025-05-19T12:00:00Z'),
      },
    });

    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'MEDIA_LIBRARY_SEEDED',
        sectionsJson: JSON.stringify(['media-library']),
        result: 'SUCCESS',
        details: 'Standart media kitabxanası faylları yaradıldı.',
      },
    });
  });
}

export async function listMediaItems(
  ctx: TenantRequestContext
): Promise<MediaLibraryItemDto[]> {
  assertMediaPermission(ctx, 'view');
  await ensureBaselineMediaItems(ctx);

  const rows = await prisma.mediaLibraryItem.findMany({
    where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
    orderBy: { updatedAt: 'desc' },
  });
  return rows.map(mapMediaRecord);
}

async function resolveMediaSource(
  ctx: TenantRequestContext,
  input: MediaItemMutationInput,
  existing?: {
    sourceType: string;
    url: string;
    assetId: string | null;
    fileName: string | null;
    mimeType: string | null;
    sizeBytes: number | null;
  }
): Promise<{
  sourceType: MediaSourceType;
  url: string;
  assetId: string | null;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
}> {
  if (input.sourceType === 'link') {
    const check = validateMediaLinkUrl(input.url, false);
    if (!check.ok) {
      throw new HttpApiError(400, 'INVALID_MEDIA_URL', check.error);
    }

    if (input.fetchToServer) {
      let fetched: { buffer: Buffer; mimeType: string };
      try {
        fetched = await safeFetchExternalAsset(
          check.normalizedUrl,
          MEDIA_UPLOAD_LIMITS.MAX_FILE_BYTES
        );
      } catch (err) {
        throw new HttpApiError(
          400,
          'REMOTE_FETCH_FAILED',
          err instanceof Error ? err.message : 'Uzaq fayl endirilə bilmədi'
        );
      }

      const detected = await fileTypeFromBuffer(fetched.buffer);
      let ext = detected ? MIME_TO_EXT[detected.mime] : undefined;
      if (!ext && fetched.mimeType === 'image/svg+xml') {
        ext = '.svg';
      }
      if (!ext) {
        const urlExt = getMediaFileExtension(new URL(check.normalizedUrl).pathname);
        if (EXT_ALLOWED_MIMES[urlExt]) ext = urlExt;
      }
      if (!ext) {
        throw new HttpApiError(
          400,
          'UNSUPPORTED_REMOTE_MEDIA',
          'Endirilən faylın tipi dəstəklənmir (yalnız şəkil, SVG, PDF və ya WOFF2).'
        );
      }

      const rawName =
        path.basename(new URL(check.normalizedUrl).pathname) || `linked-media${ext}`;
      const verified = await verifyAndSanitizeMediaBuffer(rawName, ext, fetched.buffer);
      const saved = await persistValidatedAssetBuffer(
        ctx,
        rawName,
        verified.ext,
        verified.mimeType,
        verified.buffer,
        check.normalizedUrl
      );

      return {
        sourceType: 'upload',
        url: saved.url,
        assetId: saved.assetId,
        fileName: saved.fileName,
        mimeType: saved.mimeType,
        sizeBytes: saved.sizeBytes,
      };
    }

    return {
      sourceType: 'link',
      url: check.normalizedUrl,
      assetId: null,
      fileName: input.fileName ?? null,
      mimeType: input.mimeType ?? null,
      sizeBytes: input.sizeBytes ?? null,
    };
  }

  // sourceType === 'upload'
  if (input.assetId) {
    const asset = await prisma.assetRecord.findFirst({
      where: {
        id: input.assetId,
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
      },
    });
    if (!asset) {
      throw new HttpApiError(
        404,
        'ASSET_NOT_FOUND',
        'Yüklənmiş media faylı bu şirkət/sayt üçün tapılmadı.'
      );
    }
    return {
      sourceType: 'upload',
      url: `/api/assets/${ctx.tenantId}/${asset.id}`,
      assetId: asset.id,
      fileName: input.fileName || `${asset.externalId}${asset.ext}`,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
    };
  }

  if (existing && existing.sourceType === 'upload' && !input.url) {
    return {
      sourceType: 'upload',
      url: existing.url,
      assetId: existing.assetId,
      fileName: existing.fileName,
      mimeType: existing.mimeType,
      sizeBytes: existing.sizeBytes,
    };
  }

  if (input.url) {
    const internalCheck = validateMediaLinkUrl(input.url, true);
    if (!internalCheck.ok) {
      throw new HttpApiError(400, 'INVALID_MEDIA_URL', internalCheck.error);
    }
    if (
      internalCheck.normalizedUrl.startsWith('/api/assets/') &&
      !internalCheck.normalizedUrl.startsWith(`/api/assets/${ctx.tenantId}/`)
    ) {
      throw new HttpApiError(403, 'FORBIDDEN', 'Başqa şirkətin media faylından istifadə edilə bilməz.');
    }
    return {
      sourceType: 'upload',
      url: internalCheck.normalizedUrl,
      assetId: existing?.assetId ?? null,
      fileName: input.fileName ?? existing?.fileName ?? null,
      mimeType: input.mimeType ?? existing?.mimeType ?? null,
      sizeBytes: input.sizeBytes ?? existing?.sizeBytes ?? null,
    };
  }

  throw new HttpApiError(
    400,
    'MEDIA_FILE_REQUIRED',
    'Fayl yükləmə rejimində fayl seçilməlidir və ya "Link ilə daxil et" rejimini seçin.'
  );
}

export async function createMediaItem(
  ctx: TenantRequestContext,
  rawInput: unknown
): Promise<MediaLibraryItemDto> {
  await ensureBaselineMediaItems(ctx);
  assertMediaPermission(ctx, 'create');

  const input = MEDIA_ITEM_PAYLOAD_SCHEMA.parse(rawInput);
  const resolved = await resolveMediaSource(ctx, input);
  const externalId = `md-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const defaultSubtitle =
    input.subtitle.trim() ||
    (resolved.sourceType === 'link'
      ? `Xarici link · ${input.category}`
      : [resolved.fileName, formatMediaBytes(resolved.sizeBytes)].filter(Boolean).join(' · ') ||
        input.category);

  const created = await prisma.$transaction(async (tx) => {
    const item = await tx.mediaLibraryItem.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        externalId,
        title: input.title,
        subtitle: defaultSubtitle,
        category: input.category,
        status: input.status,
        sourceType: resolved.sourceType,
        url: resolved.url,
        assetId: resolved.assetId,
        fileName: resolved.fileName,
        mimeType: resolved.mimeType,
        sizeBytes: resolved.sizeBytes,
        notes: input.notes || '',
        createdBy: ctx.actorName,
      },
    });

    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'MEDIA_ITEM_CREATE',
        sectionsJson: JSON.stringify(['media-library']),
        result: 'SUCCESS',
        details: `"${input.title}" media qeydi yaradıldı (${resolved.sourceType}).`,
      },
    });

    return item;
  });

  return mapMediaRecord(created);
}

export async function updateMediaItem(
  ctx: TenantRequestContext,
  itemId: string,
  rawInput: unknown
): Promise<MediaLibraryItemDto> {
  await ensureBaselineMediaItems(ctx);
  assertMediaPermission(ctx, 'edit');

  const existing = await prisma.mediaLibraryItem.findFirst({
    where: {
      id: itemId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!existing) {
    throw new HttpApiError(404, 'MEDIA_NOT_FOUND', 'Redaktə ediləcək media faylı tapılmadı.');
  }

  const input = MEDIA_ITEM_PAYLOAD_SCHEMA.parse(rawInput);
  const resolved = await resolveMediaSource(ctx, input, existing);

  const updated = await prisma.$transaction(async (tx) => {
    const item = await tx.mediaLibraryItem.update({
      where: { id: existing.id },
      data: {
        title: input.title,
        subtitle: input.subtitle.trim() || existing.subtitle || 'Məlumat yeniləndi',
        category: input.category,
        status: input.status,
        sourceType: resolved.sourceType,
        url: resolved.url,
        assetId: resolved.assetId,
        fileName: resolved.fileName,
        mimeType: resolved.mimeType,
        sizeBytes: resolved.sizeBytes,
        notes: input.notes || '',
      },
    });

    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'MEDIA_ITEM_UPDATE',
        sectionsJson: JSON.stringify(['media-library']),
        result: 'SUCCESS',
        details: `"${input.title}" media qeydi yeniləndi.`,
      },
    });

    return item;
  });

  return mapMediaRecord(updated);
}

export async function deleteMediaItem(
  ctx: TenantRequestContext,
  itemId: string
): Promise<void> {
  assertMediaPermission(ctx, 'delete');

  const existing = await prisma.mediaLibraryItem.findFirst({
    where: {
      id: itemId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!existing) {
    throw new HttpApiError(404, 'MEDIA_NOT_FOUND', 'Silinəcək media faylı tapılmadı.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.mediaLibraryItem.delete({ where: { id: existing.id } });
    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'MEDIA_ITEM_DELETE',
        sectionsJson: JSON.stringify(['media-library']),
        result: 'SUCCESS',
        details: `"${existing.title}" media faylı silindi.`,
      },
    });
  });
}
