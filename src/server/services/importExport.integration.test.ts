import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { ZipArchive } from 'archiver';
import { prisma } from '../db/prisma';
import { bootstrapDatabase, ensureWebsiteInDb } from '../db/bootstrap';
import { buildExportZipBuffer, loadWebsiteSnapshot } from './exportService';
import {
  analyzeUploadedPackage,
  previewImportDiff,
  rollbackImportBackup,
  rollbackThemeVersion,
  runImportJobById,
} from './importService';
import type { TenantRequestContext } from '../security/middleware';
import { sha256Hex, signManifest } from '../security/signing';
import type { PackageManifest } from '../../lib/package-schema/types';

const TENANT_A: TenantRequestContext = {
  tenantId: 'test-org-alpha',
  websiteId: 'test-site-alpha',
  actorName: 'Test Admin A',
  actorRole: 'SuperAdmin',
  tenantName: 'Alpha MMC',
  websiteName: 'alpha.az',
  categoryId: 'restoran-ve-qida-sayti',
  subCategoryId: 'kafe-ve-qehvexana',
};

const TENANT_B: TenantRequestContext = {
  tenantId: 'test-org-beta',
  websiteId: 'test-site-beta',
  actorName: 'Test Admin B',
  actorRole: 'Admin',
  tenantName: 'Beta MMC',
  websiteName: 'beta.az',
  categoryId: 'restoran-ve-qida-sayti',
  subCategoryId: 'restoran',
};

async function createCustomWeLiveZip(
  sectionsData: Record<string, unknown>,
  options?: { signed?: boolean }
): Promise<Buffer> {
  const sections = Object.keys(sectionsData) as PackageManifest['sections'];
  const checksums: Record<string, string> = {};
  const files: Array<{ name: string; content: Buffer }> = [];

  for (const sec of sections) {
    const buf = Buffer.from(JSON.stringify(sectionsData[sec]), 'utf8');
    checksums[`${sec}.json`] = sha256Hex(buf);
    files.push({ name: `${sec}.json`, content: buf });
  }

  const baseManifest: Omit<PackageManifest, 'signature'> = {
    formatVersion: '2.0',
    minPlatformVersion: '2.0.0',
    createdAt: new Date().toISOString(),
    sourceTenantHash: 'a'.repeat(64),
    packageScope: 'full',
    sourceKind: 'backup',
    sections,
    checksums,
    assets: [],
  };

  const manifest: PackageManifest = options?.signed
    ? { ...baseManifest, signature: signManifest(baseManifest) }
    : baseManifest;

  files.unshift({
    name: 'manifest.json',
    content: Buffer.from(JSON.stringify(manifest), 'utf8'),
  });

  return new Promise((resolve, reject) => {
    const archive = new ZipArchive({ zlib: { level: 6 } });
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    stream.on('data', (c: Buffer) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
    archive.on('error', reject);
    archive.pipe(stream);
    for (const f of files) {
      archive.append(f.content, { name: f.name });
    }
    archive.finalize();
  });
}

async function cleanupTestTenants() {
  await prisma.organization.deleteMany({
    where: {
      id: { in: [TENANT_A.tenantId, TENANT_B.tenantId, 'test-org-perf'] },
    },
  });
}

test('Export Tenant A -> Import Tenant B roundtrip with asset remapping, idempotency, conflict strategies, and rollbacks', async () => {
  await bootstrapDatabase();
  await cleanupTestTenants();

  try {
    await ensureWebsiteInDb(TENANT_A);
    await ensureWebsiteInDb(TENANT_B);

    // Seed distinctive theme & menu items in Tenant A
    const catA = await prisma.menuCategoryRecord.create({
      data: {
        tenantId: TENANT_A.tenantId,
        websiteId: TENANT_A.websiteId,
        externalId: 'cat-alpha-drinks',
        slug: 'alpha-drinks',
        name: 'Alpha Qəhvələr',
        description: 'Təzə qovrulmuş',
        order: 0,
        visible: true,
        contentHash: sha256Hex('cat-alpha-drinks'),
      },
    });
    await prisma.menuItemRecord.create({
      data: {
        tenantId: TENANT_A.tenantId,
        websiteId: TENANT_A.websiteId,
        categoryId: catA.id,
        externalId: 'itm-alpha-latte',
        slug: 'alpha-latte',
        name: 'Alpha Signature Latte',
        description: 'Karamelli espresso',
        price: 9.5,
        currency: 'AZN',
        available: true,
        order: 0,
        tagsJson: JSON.stringify(['Hit']),
        contentHash: sha256Hex('itm-alpha-latte'),
      },
    });

    // 1. Export full signed .weblive from Tenant A
    const exported = await buildExportZipBuffer(TENANT_A, {
      scope: 'full',
      signPackage: true,
    });
    assert.ok(exported.fileName.endsWith('.weblive'));
    assert.ok(exported.manifest.signature?.algorithm === 'ed25519');
    assert.ok(exported.manifest.assets.length >= 2);

    // 2. Analyze on Tenant B (nothing written yet)
    const analysis = await analyzeUploadedPackage(
      TENANT_B,
      exported.fileName,
      exported.buffer
    );
    assert.equal(analysis.signatureStatus, 'VALID');
    assert.ok(analysis.assetCount >= 2);

    // Tenant isolation: Tenant A cannot preview Tenant B's analysisId
    await assert.rejects(
      () => previewImportDiff(TENANT_A, analysis.analysisId),
      /tapılmadı/i
    );

    const preview = await previewImportDiff(TENANT_B, analysis.analysisId);
    assert.ok(preview.previewHtml.includes('Sandbox Preview'));
    assert.equal(preview.previewHtml.includes('<script'), false);

    // 3. Apply into Tenant B
    const job1 = await prisma.importJob.create({
      data: {
        tenantId: TENANT_B.tenantId,
        websiteId: TENANT_B.websiteId,
        analysisId: analysis.analysisId,
        strategy: 'overwrite',
        clearMissing: false,
      },
    });
    const res1 = await runImportJobById(TENANT_B, job1.id, {
      analysisId: analysis.analysisId,
      strategy: 'overwrite',
      clearMissing: false,
    });
    assert.ok(res1.backupId);

    const snapshotB = await loadWebsiteSnapshot(TENANT_B.tenantId, TENANT_B.websiteId);
    assert.equal(
      snapshotB.data.menu?.items.some((i) => i.name === 'Alpha Signature Latte'),
      true
    );
    // Verify asset URL was remapped to Tenant B's own /api/assets/<tenantB>/...
    assert.equal(
      snapshotB.data.splash?.logoUrl?.startsWith(`/api/assets/${TENANT_B.tenantId}/`),
      true
    );

    // 4. Idempotent double-import: zero duplicate menu items created
    const analysis2 = await analyzeUploadedPackage(
      TENANT_B,
      exported.fileName,
      exported.buffer
    );
    const job2 = await prisma.importJob.create({
      data: {
        tenantId: TENANT_B.tenantId,
        websiteId: TENANT_B.websiteId,
        analysisId: analysis2.analysisId,
        strategy: 'merge',
        clearMissing: false,
      },
    });
    const res2 = await runImportJobById(TENANT_B, job2.id, {
      analysisId: analysis2.analysisId,
      strategy: 'merge',
      clearMissing: false,
    });
    const menuResult2 = res2.sectionResults.find((s) => s.section === 'menu');
    assert.equal(menuResult2?.created, 0);

    const countItemsAfterSecond = await prisma.menuItemRecord.count({
      where: { websiteId: TENANT_B.websiteId, externalId: 'itm-alpha-latte' },
    });
    assert.equal(countItemsAfterSecond, 1);

    // 5. Rename strategy creates -2 slug on conflict
    const job3 = await prisma.importJob.create({
      data: {
        tenantId: TENANT_B.tenantId,
        websiteId: TENANT_B.websiteId,
        analysisId: analysis2.analysisId,
        strategy: 'rename',
        clearMissing: false,
      },
    });
    await runImportJobById(TENANT_B, job3.id, {
      analysisId: analysis2.analysisId,
      strategy: 'rename',
      clearMissing: false,
    });
    const renamedItem = await prisma.menuItemRecord.findFirst({
      where: { websiteId: TENANT_B.websiteId, slug: 'alpha-latte-2' },
    });
    assert.ok(renamedItem);

    // 6. Backup Rollback restores Tenant B's initial state (no alpha-latte)
    await rollbackImportBackup(TENANT_B, res1.backupId);
    const afterBackupRollback = await loadWebsiteSnapshot(
      TENANT_B.tenantId,
      TENANT_B.websiteId
    );
    assert.equal(
      afterBackupRollback.data.menu?.items.some(
        (i) => i.externalId === 'itm-alpha-latte'
      ),
      false
    );

    // 7. ThemeVersion 1-click rollback
    const themes = await prisma.themeVersion.findMany({
      where: { websiteId: TENANT_B.websiteId },
      orderBy: { versionNumber: 'asc' },
    });
    assert.ok(themes.length >= 2);
    const v1 = themes[0];
    const rolledTheme = await rollbackThemeVersion(
      TENANT_B,
      TENANT_B.websiteId,
      v1.id
    );
    assert.equal(rolledTheme.status, 'PUBLISHED');
  } finally {
    await cleanupTestTenants();
  }
});

test('Performance benchmark: imports 5,000 menu items & 500 image URLs inside single transaction', async () => {
  await bootstrapDatabase();
  const perfCtx: TenantRequestContext = {
    tenantId: 'test-org-perf',
    websiteId: 'test-site-perf',
    actorName: 'Perf Runner',
    actorRole: 'SuperAdmin',
    tenantName: 'Perf MMC',
    websiteName: 'perf.az',
  };

  try {
    await ensureWebsiteInDb(perfCtx);
    const categories = Array.from({ length: 20 }, (_, i) => ({
      externalId: `perf-cat-${i}`,
      slug: `perf-cat-${i}`,
      name: `Kateqoriya ${i + 1}`,
      description: '',
      order: i,
      visible: true,
    }));
    const items = Array.from({ length: 5000 }, (_, i) => ({
      externalId: `perf-itm-${i}`,
      categoryExternalId: `perf-cat-${i % 20}`,
      slug: `perf-itm-${i}`,
      name: `Məhsul #${i + 1}`,
      description: 'Toplu performans testi',
      price: (i % 50) + 5,
      currency: 'AZN',
      available: true,
      order: i,
      imageUrl: `https://cdn.example.com/img-${i % 500}.webp`,
      tags: ['Bulk'],
    }));

    const zipBuf = await createCustomWeLiveZip(
      { menu: { categories, items } },
      { signed: true }
    );

    const t0 = Date.now();
    const analysis = await analyzeUploadedPackage(perfCtx, 'perf-5k.weblive', zipBuf);
    const job = await prisma.importJob.create({
      data: {
        tenantId: perfCtx.tenantId,
        websiteId: perfCtx.websiteId,
        analysisId: analysis.analysisId,
        strategy: 'overwrite',
        clearMissing: false,
      },
    });
    const result = await runImportJobById(perfCtx, job.id, {
      analysisId: analysis.analysisId,
      strategy: 'overwrite',
      clearMissing: false,
    });
    const elapsedMs = Date.now() - t0;

    const insertedCount = await prisma.menuItemRecord.count({
      where: { websiteId: perfCtx.websiteId },
    });
    assert.equal(insertedCount, 5000);
    assert.equal(result.sectionResults[0].created, 5020);
    assert.ok(elapsedMs < 20000, `Expected <20s, took ${elapsedMs}ms`);
  } finally {
    await cleanupTestTenants();
  }
});
