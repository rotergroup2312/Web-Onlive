import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { ZipArchive } from 'archiver';
import { bootstrapDatabase, MODULE_ASSETS_STORAGE_ROOT } from '../db/bootstrap';
import { prisma } from '../db/prisma';
import type { TenantRequestContext } from '../security/middleware';
import {
  buildSiteModulePreviewHtml,
  compileTypeScriptCode,
  createSiteModule,
  deleteSiteModule,
  listSiteModules,
  listSiteModuleVersions,
  processUploadedModuleZip,
  rollbackSiteModuleVersion,
  updateSiteModule,
} from './siteModulesService';

const TS_SUFFIX = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const TENANT_A = `org-sitemod-a-${TS_SUFFIX}`;
const SITE_A = `site-sitemod-a-${TS_SUFFIX}`;
const TENANT_B = `org-sitemod-b-${TS_SUFFIX}`;
const SITE_B = `site-sitemod-b-${TS_SUFFIX}`;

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

async function buildRawZip(
  entries: Array<{ name: string; content: Buffer | string; mode?: number }>
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const archive = new ZipArchive({ zlib: { level: 9 } });
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    stream.on('data', (c: Buffer) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
    archive.on('error', reject);
    archive.pipe(stream);
    for (const entry of entries) {
      archive.append(
        typeof entry.content === 'string'
          ? Buffer.from(entry.content, 'utf8')
          : entry.content,
        {
          name: entry.name,
          mode: entry.mode,
        }
      );
    }
    archive.finalize();
  });
}

test.after(async () => {
  await prisma.siteModuleVersion.deleteMany({
    where: { tenantId: { in: [TENANT_A, TENANT_B] } },
  });
  await prisma.siteModuleRecord.deleteMany({
    where: { tenantId: { in: [TENANT_A, TENANT_B] } },
  });
  await prisma.packageAuditLog.deleteMany({
    where: { tenantId: { in: [TENANT_A, TENANT_B] } },
  });
  await prisma.assetRecord.deleteMany({
    where: { tenantId: { in: [TENANT_A, TENANT_B] } },
  });
  await prisma.website.deleteMany({
    where: { organizationId: { in: [TENANT_A, TENANT_B] } },
  });
  await prisma.organization.deleteMany({
    where: { id: { in: [TENANT_A, TENANT_B] } },
  });
  await fs
    .rm(path.resolve(MODULE_ASSETS_STORAGE_ROOT, TENANT_A), {
      recursive: true,
      force: true,
    })
    .catch(() => {});
  await fs
    .rm(path.resolve(MODULE_ASSETS_STORAGE_ROOT, TENANT_B), {
      recursive: true,
      force: true,
    })
    .catch(() => {});
});

test('1. Baseline modules sm-1 and sm-2 remain backward-compatible with null code fields', async () => {
  await bootstrapDatabase();

  const list = await listSiteModules(CTX_SUPER);
  assert.equal(list.length >= 2, true);

  const splash = list.find((m) => m.externalId === 'sm-1');
  const cart = list.find((m) => m.externalId === 'sm-2');
  assert.ok(splash, 'sm-1 Açılış Splash Ekranı seeded');
  assert.ok(cart, 'sm-2 Onlayn Səbət və Kassa seeded');
  assert.equal(splash.title, 'Açılış Splash Ekranı (0.8 san)');
  assert.equal(splash.category, 'Görünüş');
  assert.equal(splash.status, 'active');
  assert.equal(splash.htmlCode, null);
  assert.equal(cart.title, 'Onlayn Səbət və Kassa');
  assert.equal(cart.category, 'Satış');

  // Legacy-style metadata edit without any code keeps working cleanly
  const updatedLegacy = await updateSiteModule(CTX_SUPER, splash.id, {
    title: splash.title,
    subtitle: splash.subtitle,
    category: splash.category,
    status: 'active',
    notes: 'Sürətli açılış aktivdir',
  });
  assert.equal(updatedLegacy.notes, 'Sürətli açılış aktivdir');
  assert.equal(updatedLegacy.htmlCode, null);
});

test('2. TypeScript compile via esbuild blocks invalid TS from saving and compiles valid HTML/CSS/JS/TS module', async () => {
  const badCompile = await compileTypeScriptCode('const count: number = ;');
  assert.equal(badCompile.ok, false);
  assert.equal(badCompile.errors.length > 0, true);

  await assert.rejects(
    () =>
      createSiteModule(CTX_SUPER, {
        title: 'Xətalı TS Modul',
        category: 'Görünüş',
        status: 'active',
        inputMode: 'editor',
        htmlCode: '<div>Test</div>',
        tsCode: 'const broken: string = ;',
      }),
    /TypeScript kompilyasiya xətası/i
  );

  const created = await createSiteModule(CTX_SUPER, {
    title: 'Canlı Aksiyalar Banneri',
    subtitle: 'HTML + CSS + JS + TS modulu',
    category: 'Görünüş',
    status: 'active',
    inputMode: 'editor',
    htmlCode: '<div id="promo">Salam</div>',
    cssCode: '#promo { color: #FF4E00; font-weight: 700; }',
    jsCode: 'window.__jsMarker = "ok";',
    tsCode: 'const msg: string = "TS İşləyir"; document.getElementById("promo")?.setAttribute("data-msg", msg);',
  });

  assert.equal(created.currentVersion, 1);
  assert.ok(created.compiledJs && created.compiledJs.includes('TS'));
  const previewHtml = await buildSiteModulePreviewHtml(CTX_SUPER, created.id, 'dark');
  assert.equal(previewHtml.includes('<div id="promo">Salam</div>'), true);
  assert.equal(previewHtml.includes('window.__jsMarker = "ok";'), true);
  assert.equal(previewHtml.includes('default-src \'none\''), true);
});

test('3. ZIP upload extracts valid index.html + CSS + TS + PNG and rejects malicious/invalid ZIPs', async () => {
  const validZip = await buildRawZip([
    {
      name: 'index.html',
      content:
        '<!DOCTYPE html><html><head><link href="styles/main.css" rel="stylesheet"></head><body><img src="assets/logo.png"><div id="zip-root">ZIP OK</div><script src="app.ts"></script></body></html>',
    },
    {
      name: 'styles/main.css',
      content: '#zip-root { padding: 12px; background: #161311; }',
    },
    {
      name: 'app.ts',
      content: 'const label: string = "ZIP TS Ready"; console.log(label);',
    },
    {
      name: 'assets/logo.png',
      content: VALID_PNG_1X1,
    },
  ]);

  const extracted = await processUploadedModuleZip(CTX_SUPER, validZip);
  assert.equal(extracted.entryPath, 'index.html');
  assert.equal(extracted.files.length, 4);
  assert.equal(extracted.htmlCode.includes('data:image/png;base64,'), true);
  assert.equal(extracted.cssCode.includes('#zip-root'), true);
  assert.equal(extracted.compiledJs.includes('ZIP TS Ready'), true);

  const createdFromZip = await createSiteModule(CTX_SUPER, {
    title: 'ZIP Kampaniya Bloku',
    category: 'Satış',
    status: 'active',
    inputMode: 'zip',
    htmlCode: extracted.htmlCode,
    cssCode: extracted.cssCode,
    jsCode: extracted.jsCode,
    tsCode: extracted.tsCode,
    compiledJs: extracted.compiledJs,
    entryPath: extracted.entryPath,
    zipFiles: extracted.files,
  });
  assert.equal(createdFromZip.inputMode, 'zip');
  assert.equal(createdFromZip.zipFiles.length, 4);

  // Reject missing index.html
  const noIndexZip = await buildRawZip([
    { name: 'about.html', content: '<h1>No Index</h1>' },
  ]);
  await assert.rejects(
    () => processUploadedModuleZip(CTX_SUPER, noIndexZip),
    /index\.html/i
  );

  // Reject disallowed extension (.php)
  const phpZip = await buildRawZip([
    { name: 'index.html', content: '<h1>OK</h1>' },
    { name: 'shell.php', content: '<?php echo 1; ?>' },
  ]);
  await assert.rejects(
    () => processUploadedModuleZip(CTX_SUPER, phpZip),
    /İcazə verilməyən fayl uzantısı/i
  );

  // Reject Zip-Slip (../)
  const zipSlip = await buildRawZip([
    { name: 'index.html', content: '<h1>OK</h1>' },
    { name: '../../etc/passwd.txt', content: 'evil' },
  ]);
  await assert.rejects(
    () => processUploadedModuleZip(CTX_SUPER, zipSlip),
    /icazə|təhlükəli|uzantısı|yol/i
  );

  // Reject symlink entry (0o120777)
  const symlinkZip = await new Promise<Buffer>((resolve, reject) => {
    const archive = new ZipArchive({ zlib: { level: 9 } });
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    stream.on('data', (c: Buffer) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
    archive.on('error', reject);
    archive.pipe(stream);
    archive.append(Buffer.from('<h1>OK</h1>', 'utf8'), { name: 'index.html' });
    archive.symlink('link.html', '/etc/passwd');
    archive.finalize();
  });
  await assert.rejects(
    () => processUploadedModuleZip(CTX_SUPER, symlinkZip),
    /Simvolik keçid|symlink/i
  );

  // Reject fake PNG magic-byte mismatch
  const fakePngZip = await buildRawZip([
    { name: 'index.html', content: '<h1>OK</h1>' },
    { name: 'logo.png', content: 'not a real png image' },
  ]);
  await assert.rejects(
    () => processUploadedModuleZip(CTX_SUPER, fakePngZip),
    /magic-byte/i
  );

  // Reject oversized archive (>10MB)
  const fakeHugeBuffer = Buffer.alloc(10 * 1024 * 1024 + 64, 0x50);
  await assert.rejects(
    () => processUploadedModuleZip(CTX_SUPER, fakeHugeBuffer),
    /10MB/i
  );
});

test('4. Version history retains >= 10 versions and supports rollback to earlier version', async () => {
  const mod = await createSiteModule(CTX_SUPER, {
    title: 'Versiyalanan Modul',
    category: 'Əlaqə',
    status: 'active',
    inputMode: 'editor',
    htmlCode: '<p>v1</p>',
    cssCode: 'p { color: #111; }',
  });

  let current = mod;
  for (let v = 2; v <= 12; v++) {
    current = await updateSiteModule(CTX_SUPER, mod.id, {
      title: 'Versiyalanan Modul',
      category: 'Əlaqə',
      status: 'active',
      inputMode: 'editor',
      htmlCode: `<p>v${v}</p>`,
      cssCode: `p { color: #${String(v).padStart(3, '0')}; }`,
      commitNote: `Yeniləmə v${v}`,
    });
  }

  assert.equal(current.currentVersion, 12);
  const versions = await listSiteModuleVersions(CTX_SUPER, mod.id);
  assert.ok(versions.length >= 10, 'Retains at least last 10 versions');
  assert.equal(versions[0].versionNumber, 12);

  const v1 = versions.find((v) => v.versionNumber === 1);
  assert.ok(v1, 'v1 still present in retained 20 versions');

  const rolled = await rollbackSiteModuleVersion(CTX_SUPER, mod.id, v1.id);
  assert.equal(rolled.module.currentVersion, 13);
  assert.equal(rolled.module.htmlCode, '<p>v1</p>');
  assert.equal(rolled.module.cssCode, 'p { color: #111; }');
});

test('5. Server RBAC blocks Employee from writing code and enforces strict Tenant Isolation', async () => {
  const tenantAMod = await createSiteModule(CTX_SUPER, {
    title: 'Tenant A Gizli Modul',
    category: 'Görünüş',
    status: 'active',
    inputMode: 'editor',
    htmlCode: '<div>Tenant A</div>',
  });

  await assert.rejects(
    () =>
      createSiteModule(CTX_EMPLOYEE, {
        title: 'İcazəsiz Cəhd',
        category: 'Görünüş',
        status: 'active',
        inputMode: 'editor',
        htmlCode: '<script>alert(1)</script>',
      }),
    /icazə|SuperAdmin/i
  );

  // Tenant B cannot view, edit, rollback, preview, or delete Tenant A's module
  await assert.rejects(
    () => listSiteModuleVersions(CTX_TENANT_B, tenantAMod.id),
    /tapılmadı/i
  );
  await assert.rejects(
    () =>
      updateSiteModule(CTX_TENANT_B, tenantAMod.id, {
        title: 'Hijacked',
        category: 'Görünüş',
        status: 'active',
      }),
    /tapılmadı/i
  );
  await assert.rejects(
    () => buildSiteModulePreviewHtml(CTX_TENANT_B, tenantAMod.id, 'dark'),
    /tapılmadı/i
  );
  await assert.rejects(
    () => deleteSiteModule(CTX_TENANT_B, tenantAMod.id),
    /tapılmadı/i
  );
});
