import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ASSETS_STORAGE_ROOT, bootstrapDatabase } from '../db/bootstrap';
import { prisma } from '../db/prisma';
import type { TenantRequestContext } from '../security/middleware';
import {
  createMediaItem,
  deleteMediaItem,
  listMediaItems,
  processUploadedMediaFile,
  updateMediaItem,
} from './mediaLibraryService';

const TS_SUFFIX = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const TENANT_A = `org-media-a-${TS_SUFFIX}`;
const SITE_A = `site-media-a-${TS_SUFFIX}`;
const TENANT_B = `org-media-b-${TS_SUFFIX}`;
const SITE_B = `site-media-b-${TS_SUFFIX}`;

const CTX_SUPER: TenantRequestContext = {
  tenantId: TENANT_A,
  websiteId: SITE_A,
  actorName: 'Elvin Məmmədov',
  actorRole: 'SuperAdmin',
  tenantName: 'Bakı Elektronika MMC',
  websiteName: 'bakuelektronika.az',
  categoryId: 'muessise-sayti',
  subCategoryId: 'elektronika-magazasi',
};

const CTX_EMPLOYEE: TenantRequestContext = {
  ...CTX_SUPER,
  actorName: 'Əməkdaş',
  actorRole: 'Employee',
};

const CTX_TENANT_B: TenantRequestContext = {
  tenantId: TENANT_B,
  websiteId: SITE_B,
  actorName: 'Digər Şirkət Admin',
  actorRole: 'SuperAdmin',
  tenantName: 'Digər MMC',
  websiteName: 'diger.az',
  categoryId: 'muessise-sayti',
  subCategoryId: 'umumi',
};

const VALID_PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

test.after(async () => {
  await prisma.mediaLibraryItem.deleteMany({
    where: { tenantId: { in: [TENANT_A, TENANT_B] } },
  });
  await prisma.assetRecord.deleteMany({
    where: { tenantId: { in: [TENANT_A, TENANT_B] } },
  });
  await prisma.packageAuditLog.deleteMany({
    where: { tenantId: { in: [TENANT_A, TENANT_B] } },
  });
  await prisma.website.deleteMany({
    where: { organizationId: { in: [TENANT_A, TENANT_B] } },
  });
  await prisma.organization.deleteMany({
    where: { id: { in: [TENANT_A, TENANT_B] } },
  });
  await fs
    .rm(path.resolve(ASSETS_STORAGE_ROOT, TENANT_A), {
      recursive: true,
      force: true,
    })
    .catch(() => {});
  await fs
    .rm(path.resolve(ASSETS_STORAGE_ROOT, TENANT_B), {
      recursive: true,
      force: true,
    })
    .catch(() => {});
});

test('1. Baseline media items md-1 and md-2 seed cleanly and stay editable', async () => {
  await bootstrapDatabase();

  const list = await listMediaItems(CTX_SUPER);
  assert.equal(list.length >= 2, true);
  const hero = list.find((m) => m.externalId === 'md-1');
  const logo = list.find((m) => m.externalId === 'md-2');
  assert.ok(hero);
  assert.ok(logo);
  assert.equal(hero.title, 'hero-kampaniya-yaz.webp');
  assert.equal(logo.title, 'brend-loqo-dark.svg');
});

test('2. File upload validates magic bytes, sanitizes SVG, stores AssetRecord, and rejects dangerous files', async () => {
  const uploadedPng = await processUploadedMediaFile(
    CTX_SUPER,
    'banner-promo.png',
    VALID_PNG_1X1
  );
  assert.equal(uploadedPng.mimeType, 'image/png');
  assert.equal(uploadedPng.url.startsWith(`/api/assets/${TENANT_A}/`), true);

  const created = await createMediaItem(CTX_SUPER, {
    title: 'Yay Kampaniyası Banner',
    category: 'Banner',
    status: 'active',
    sourceType: 'upload',
    assetId: uploadedPng.assetId,
    url: uploadedPng.url,
    fileName: uploadedPng.fileName,
    mimeType: uploadedPng.mimeType,
    sizeBytes: uploadedPng.sizeBytes,
  });
  assert.equal(created.sourceType, 'upload');
  assert.equal(created.assetId, uploadedPng.assetId);

  // Clean SVG sanitizes onload attributes
  const dirtySvg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle cx="5" cy="5" r="4"/></svg>',
    'utf8'
  );
  const uploadedSvg = await processUploadedMediaFile(CTX_SUPER, 'icon.svg', dirtySvg);
  assert.equal(uploadedSvg.mimeType, 'image/svg+xml');

  // Reject SVG with <script>
  await assert.rejects(
    () =>
      processUploadedMediaFile(
        CTX_SUPER,
        'xss.svg',
        Buffer.from('<svg><script>alert(1)</script></svg>', 'utf8')
      ),
    /icazə verilməyən skript/i
  );

  // Reject fake PNG magic-byte mismatch
  await assert.rejects(
    () =>
      processUploadedMediaFile(
        CTX_SUPER,
        'fake.png',
        Buffer.from('not a png file', 'utf8')
      ),
    /uyğun gəlmir/i
  );

  // Reject disallowed extension
  await assert.rejects(
    () =>
      processUploadedMediaFile(
        CTX_SUPER,
        'shell.php',
        Buffer.from('<?php echo 1; ?>', 'utf8')
      ),
    /İcazə verilməyən fayl formatı/i
  );

  // Reject > 10MB file
  await assert.rejects(
    () =>
      processUploadedMediaFile(
        CTX_SUPER,
        'huge.png',
        Buffer.alloc(10 * 1024 * 1024 + 32, 0x89)
      ),
    /10MB/i
  );
});

test('3. Link input saves valid external URLs, supports editing source mode, and rejects unsafe URLs', async () => {
  const createdLink = await createMediaItem(CTX_SUPER, {
    title: 'Xarici CDN Məhsul Şəkli',
    category: 'Məhsul',
    status: 'active',
    sourceType: 'link',
    url: 'https://cdn.example.com/products/phone.webp',
  });
  assert.equal(createdLink.sourceType, 'link');
  assert.equal(createdLink.url, 'https://cdn.example.com/products/phone.webp');

  const updated = await updateMediaItem(CTX_SUPER, createdLink.id, {
    title: 'Yenilənmiş CDN Linki',
    category: 'Məhsul',
    status: 'completed',
    sourceType: 'link',
    url: 'https://cdn.example.com/products/phone-v2.webp',
  });
  assert.equal(updated.url, 'https://cdn.example.com/products/phone-v2.webp');
  assert.equal(updated.status, 'completed');

  // Reject javascript: and internal IP/localhost URLs
  await assert.rejects(
    () =>
      createMediaItem(CTX_SUPER, {
        title: 'XSS Link',
        category: 'Banner',
        status: 'active',
        sourceType: 'link',
        url: 'javascript:alert(1)',
      }),
    /http|URL/i
  );

  await assert.rejects(
    () =>
      createMediaItem(CTX_SUPER, {
        title: 'SSRF Link',
        category: 'Banner',
        status: 'active',
        sourceType: 'link',
        url: 'http://169.254.169.254/latest/meta-data/',
      }),
    /Daxili şəbəkə/i
  );
});

test('4. RBAC blocks Employee and enforces Tenant Isolation on media items and assets', async () => {
  const uploaded = await processUploadedMediaFile(
    CTX_SUPER,
    'tenant-a.png',
    VALID_PNG_1X1
  );
  const itemA = await createMediaItem(CTX_SUPER, {
    title: 'Tenant A Şəkil',
    category: 'Banner',
    status: 'active',
    sourceType: 'upload',
    assetId: uploaded.assetId,
    url: uploaded.url,
  });

  await assert.rejects(
    () =>
      processUploadedMediaFile(CTX_EMPLOYEE, 'emp.png', VALID_PNG_1X1),
    /icazəniz yoxdur/i
  );

  // Tenant B cannot reference Tenant A's uploaded assetId
  await assert.rejects(
    () =>
      createMediaItem(CTX_TENANT_B, {
        title: 'Cross-Tenant Asset',
        category: 'Banner',
        status: 'active',
        sourceType: 'upload',
        assetId: uploaded.assetId,
        url: uploaded.url,
      }),
    /tapılmadı/i
  );

  // Tenant B cannot edit or delete Tenant A's media item
  await assert.rejects(
    () =>
      updateMediaItem(CTX_TENANT_B, itemA.id, {
        title: 'Hijacked',
        category: 'Banner',
        status: 'active',
        sourceType: 'link',
        url: 'https://example.com/x.png',
      }),
    /tapılmadı/i
  );

  await assert.rejects(
    () => deleteMediaItem(CTX_TENANT_B, itemA.id),
    /tapılmadı/i
  );
});
