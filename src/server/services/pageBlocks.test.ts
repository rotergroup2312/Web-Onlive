import test from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapDatabase } from '../db/bootstrap';
import { prisma } from '../db/prisma';
import type { TenantRequestContext } from '../security/middleware';
import { loadWebsiteSnapshot } from './exportService';
import {
  buildPublishedStaticHtml,
  getLatestPublishedSite,
  getWebsitePageBlocks,
  getWebsitePublishStatus,
  publishWebsiteSite,
  saveWebsitePageBlocks,
} from './pageBlocksService';

const TEST_ORG = `org-pageblocks-test-${Date.now()}`;
const TEST_SITE = `site-pageblocks-test-${Date.now()}`;
const OTHER_SITE = `site-pageblocks-other-${Date.now()}`;

const CTX: TenantRequestContext = {
  tenantId: TEST_ORG,
  websiteId: TEST_SITE,
  actorName: 'Test Redaktor',
  actorRole: 'SuperAdmin',
  tenantName: 'Test MMC',
  websiteName: 'testsite.az',
  categoryId: 'muessise-sayti',
  subCategoryId: 'restoran-ve-kafe',
};

const OTHER_CTX: TenantRequestContext = {
  ...CTX,
  websiteId: OTHER_SITE,
  websiteName: 'othersite.az',
};

test('saveWebsitePageBlocks persists per-block HTML, CSS, JS isolated per website and exports in .weblive snapshot', async () => {
  await bootstrapDatabase();

  const initial = await getWebsitePageBlocks(CTX);
  assert.ok(initial.length >= 3, 'Bootstrapped site has default page blocks');

  const updatedPayload = initial.map((blk, idx) =>
    idx === 0
      ? {
          ...blk,
          props: {
            ...blk.props,
            heading: 'Xüsusi Kodlu Hero',
            customHtml: '<section class="custom-hero"><h1>Xüsusi Hero</h1></section>',
            customCss: '.custom-hero { background: #181412; color: #FF4E00; }',
            customJs: 'document.body.dataset.heroInit = "true";',
            codeEnabled: true,
          },
        }
      : blk
  );

  const saved = await saveWebsitePageBlocks(CTX, updatedPayload);
  assert.equal(saved.savedCount, updatedPayload.length);
  assert.equal(saved.blocks[0].props.codeEnabled, true);
  assert.equal(
    saved.blocks[0].props.customHtml,
    '<section class="custom-hero"><h1>Xüsusi Hero</h1></section>'
  );
  assert.equal(
    saved.blocks[0].props.customCss,
    '.custom-hero { background: #181412; color: #FF4E00; }'
  );
  assert.equal(
    saved.blocks[0].props.customJs,
    'document.body.dataset.heroInit = "true";'
  );

  // Verify export snapshot picks up customHtml / customCss / customJs
  const snapshot = await loadWebsiteSnapshot(TEST_ORG, TEST_SITE);
  const exportedHero = snapshot.data.pages?.blocks[0];
  assert.ok(exportedHero);
  assert.equal(exportedHero.props.codeEnabled, true);
  assert.equal(
    exportedHero.props.customHtml,
    '<section class="custom-hero"><h1>Xüsusi Hero</h1></section>'
  );

  // Verify isolation: another website does not receive TEST_SITE custom code
  const otherBlocks = await getWebsitePageBlocks(OTHER_CTX);
  assert.equal(otherBlocks[0].props.codeEnabled ?? false, false);
  assert.equal(otherBlocks[0].props.customHtml, undefined);

  // Cleanup test organization
  await prisma.organization.delete({ where: { id: TEST_ORG } }).catch(() => {});
});

test('publishWebsiteSite validates JS syntax, creates SitePublishRecord & ImportBackup, and embeds sandboxed iframes', async () => {
  await bootstrapDatabase();
  const orgId = `org-pub-test-${Date.now()}`;
  const siteId = `site-pub-test-${Date.now()}`;
  const pubCtx: TenantRequestContext = {
    ...CTX,
    tenantId: orgId,
    websiteId: siteId,
  };

  try {
    const initial = await getWebsitePageBlocks(pubCtx);
    const initialStatus = await getWebsitePublishStatus(pubCtx);
    assert.equal(initialStatus.status, 'draft');
    assert.equal(initialStatus.versionNumber, null);

    // Invalid JS syntax must reject before creating publish record
    const invalidBlocks = initial.map((blk, idx) =>
      idx === 0
        ? {
            ...blk,
            props: {
              ...blk.props,
              codeEnabled: true,
              customHtml: '<section id="woHero">Test</section>',
              customJs: 'const x = (((;',
            },
          }
        : blk
    );
    await assert.rejects(() => publishWebsiteSite(pubCtx, invalidBlocks), /sintaksis/i);

    // Valid custom code block publishes cleanly
    const validBlocks = initial.map((blk, idx) =>
      idx === 0
        ? {
            ...blk,
            props: {
              ...blk.props,
              codeEnabled: true,
              customHtml: '<section class="wo-hero" id="woHero"><h1>Canlı Hero</h1></section>',
              customCss: '.wo-hero { color: #fff; }',
              customJs: 'const el = document.getElementById("woHero"); if (el) el.dataset.ok = "1";',
            },
          }
        : blk
    );

    const published = await publishWebsiteSite(pubCtx, validBlocks);
    assert.equal(published.versionNumber, 1);
    assert.equal(published.status, 'published');
    assert.equal(published.publishedHtml.includes('sandbox="allow-scripts"'), true);
    assert.equal(published.publishedHtml.includes('allow-same-origin'), false);
    assert.equal(published.publishedHtml.includes('Canlı Hero'), true);

    const statusAfter = await getWebsitePublishStatus(pubCtx);
    assert.equal(statusAfter.status, 'published');
    assert.equal(statusAfter.versionNumber, 1);
    assert.equal(statusAfter.publishedBlocksHash, published.blocksHash);

    const latest = await getLatestPublishedSite(pubCtx);
    assert.ok(latest);
    assert.equal(latest.versionNumber, 1);

    const backups = await prisma.importBackup.findMany({
      where: { tenantId: orgId, websiteId: siteId },
    });
    assert.equal(backups.length >= 1, true);

    const staticHtml = buildPublishedStaticHtml('testsite.az', 'testsite.az', validBlocks);
    assert.equal(staticHtml.includes('sandbox="allow-scripts"'), true);
  } finally {
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  }
});
