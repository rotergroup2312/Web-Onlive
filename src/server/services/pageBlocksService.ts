import vm from 'node:vm';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { buildDefaultThemeTokens, ensureWebsiteInDb } from '../db/bootstrap';
import { HttpApiError, type TenantRequestContext } from '../security/middleware';
import { sanitizeBlock } from '../security/sanitizer';
import { sha256Hex } from '../security/signing';
import { validateExternalAssetUrl } from '../security/ssrf';
import { PAGE_BLOCK_SCHEMA } from '../../lib/package-schema/schemas';
import type {
  NormalizedPageBlock,
  ThemeDesignTokens,
} from '../../lib/package-schema/types';
import type { BlockType, PageBlock } from '../../modules/page-editor/types';
import {
  BLOCK_CSS_LIMIT,
  BLOCK_HTML_LIMIT,
  BLOCK_JS_LIMIT,
  buildBlockSandboxSrcDoc,
  canonicalBlocksJson,
  escapeHtml,
} from '../../modules/page-editor/services/blockCodeSandbox';
import { loadWebsiteSnapshot } from './exportService';

export const EDITOR_BLOCKS_PAYLOAD_SCHEMA = z.object({
  blocks: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        type: PAGE_BLOCK_SCHEMA.shape.type,
        visible: z.boolean().default(true),
        props: PAGE_BLOCK_SCHEMA.shape.props,
      })
    )
    .max(200),
});

export interface SitePublishStatusDto {
  status: 'published' | 'draft';
  versionNumber: number | null;
  publishedAt: string | null;
  publishedBlocksHash: string | null;
  publishedBlocksJson: string | null;
}

export interface SitePublishResultDto {
  publishId: string;
  versionNumber: number;
  status: 'published';
  publishedAt: string;
  blocksHash: string;
  blocks: PageBlock[];
  publishedHtml: string;
  deployHookStatus: 'skipped' | 'triggered' | 'failed';
}

export function mapRecordToEditorBlock(record: {
  externalId: string;
  type: string;
  visible: boolean;
  propsJson: string;
}): PageBlock {
  let parsedProps: PageBlock['props'] = {
    heading: '',
    subheading: '',
  };
  try {
    const raw = JSON.parse(record.propsJson) as PageBlock['props'];
    parsedProps = {
      heading: typeof raw.heading === 'string' ? raw.heading : '',
      subheading: typeof raw.subheading === 'string' ? raw.subheading : '',
      ctaLabel: typeof raw.ctaLabel === 'string' ? raw.ctaLabel : undefined,
      accentColor:
        typeof raw.accentColor === 'string' ? raw.accentColor : undefined,
      imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl : undefined,
      htmlSnippet:
        typeof raw.htmlSnippet === 'string' ? raw.htmlSnippet : undefined,
      customHtml:
        typeof raw.customHtml === 'string' ? raw.customHtml : undefined,
      customCss: typeof raw.customCss === 'string' ? raw.customCss : undefined,
      customJs: typeof raw.customJs === 'string' ? raw.customJs : undefined,
      codeEnabled:
        typeof raw.codeEnabled === 'boolean' ? raw.codeEnabled : undefined,
      items: Array.isArray(raw.items) ? raw.items : undefined,
    };
  } catch {
    // keep safe empty fallback
  }

  return {
    id: record.externalId,
    type: record.type as BlockType,
    visible: record.visible,
    props: parsedProps,
  };
}

export function validateBlocksServer(blocks: PageBlock[]): void {
  const visibleBlocks = blocks.filter((b) => b.visible);
  if (blocks.length === 0 || visibleBlocks.length === 0) {
    throw new HttpApiError(
      400,
      'EMPTY_VISIBLE_BLOCKS',
      'Yayımlamaq üçün ən azı 1 görünən blok olmalıdır'
    );
  }

  for (const blk of blocks) {
    const label = blk.props.heading?.trim() || blk.type;
    if ((blk.props.customHtml?.length ?? 0) > BLOCK_HTML_LIMIT) {
      throw new HttpApiError(
        400,
        'HTML_LIMIT_EXCEEDED',
        `"${label}" blokunun HTML kodu ${BLOCK_HTML_LIMIT} simvol limitini aşır`
      );
    }
    if ((blk.props.customCss?.length ?? 0) > BLOCK_CSS_LIMIT) {
      throw new HttpApiError(
        400,
        'CSS_LIMIT_EXCEEDED',
        `"${label}" blokunun CSS kodu ${BLOCK_CSS_LIMIT} simvol limitini aşır`
      );
    }
    if ((blk.props.customJs?.length ?? 0) > BLOCK_JS_LIMIT) {
      throw new HttpApiError(
        400,
        'JS_LIMIT_EXCEEDED',
        `"${label}" blokunun JS kodu ${BLOCK_JS_LIMIT} simvol limitini aşır`
      );
    }
    if (blk.props.codeEnabled && blk.props.customJs?.trim()) {
      try {
        // Parse-only syntax validation without execution
        new vm.Script(blk.props.customJs);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new HttpApiError(
          400,
          'JS_SYNTAX_ERROR',
          `"${label}" blokunda JS sintaksis xətası: ${msg}`
        );
      }
    }
  }
}

export function buildPublishedStaticHtml(
  websiteName: string,
  domain: string,
  blocks: PageBlock[],
  theme?: ThemeDesignTokens
): string {
  const tokens = theme ?? buildDefaultThemeTokens('modern', websiteName);
  const mode: 'dark' | 'light' = tokens.mode === 'light' ? 'light' : 'dark';
  const visibleBlocks = blocks.filter((b) => b.visible);

  const sectionsHtml = visibleBlocks
    .map((blk) => {
      if (blk.props.codeEnabled) {
        const sandboxDoc = buildBlockSandboxSrcDoc(blk, mode);
        return `<section class="wo-published-sandbox-wrap" data-block-id="${escapeHtml(
          blk.id
        )}">
  <iframe
    title="${escapeHtml(blk.props.heading || blk.type)}"
    sandbox="allow-scripts"
    srcdoc="${escapeHtml(sandboxDoc)}"
    style="width:100%;min-height:540px;border:0;display:block;"
  ></iframe>
</section>`;
      }

      const itemsHtml =
        blk.props.items && blk.props.items.length > 0
          ? `<div class="wo-grid">${blk.props.items
              .map(
                (it) => `<article class="wo-card">
  <div class="wo-card-head">
    <strong>${escapeHtml(it.title)}</strong>
    ${it.meta ? `<span class="wo-meta">${escapeHtml(it.meta)}</span>` : ''}
  </div>
  <p>${escapeHtml(it.detail)}</p>
</article>`
              )
              .join('')}</div>`
          : '';

      return `<section class="wo-section wo-section-${escapeHtml(
        blk.type
      )}" data-block-id="${escapeHtml(blk.id)}">
  <div class="wo-container">
    ${
      blk.type === 'hero'
        ? `<span class="wo-pill">${escapeHtml(websiteName)}</span>`
        : ''
    }
    <h2>${escapeHtml(blk.props.heading)}</h2>
    <p class="wo-sub">${escapeHtml(blk.props.subheading)}</p>
    ${
      blk.props.ctaLabel
        ? `<span class="wo-cta">${escapeHtml(blk.props.ctaLabel)}</span>`
        : ''
    }
    ${itemsHtml}
  </div>
</section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="az">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(websiteName)}</title>
  <meta name="generator" content="Web Onlive" />
  <style>
    :root {
      --primary: ${escapeHtml(tokens.colors.primary)};
      --bg: ${escapeHtml(tokens.colors.background)};
      --text: ${escapeHtml(tokens.colors.text)};
      --muted: ${escapeHtml(tokens.colors.textMuted)};
      --border: ${escapeHtml(tokens.colors.border)};
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: ${escapeHtml(tokens.typography.fontFamily)}, system-ui, sans-serif;
    }
    .wo-section {
      padding: 56px 24px;
      border-bottom: 1px solid var(--border);
    }
    .wo-container {
      max-width: 1120px;
      margin: 0 auto;
    }
    .wo-pill {
      display: inline-block;
      padding: 6px 14px;
      border-radius: 999px;
      background: rgba(255,78,0,0.14);
      color: var(--primary);
      font-size: 12px;
      font-weight: 700;
      margin-bottom: 14px;
    }
    h2 {
      margin: 0 0 12px;
      font-size: clamp(24px, 3vw, 40px);
      line-height: 1.18;
    }
    .wo-sub {
      margin: 0 0 20px;
      color: var(--muted);
      line-height: 1.6;
      max-width: 680px;
    }
    .wo-cta {
      display: inline-block;
      padding: 12px 22px;
      border-radius: 14px;
      background: var(--primary);
      color: #fff;
      font-weight: 700;
      font-size: 14px;
    }
    .wo-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
      margin-top: 24px;
    }
    .wo-card {
      padding: 18px;
      border-radius: 16px;
      border: 1px solid var(--border);
      background: rgba(255,255,255,0.03);
    }
    .wo-card-head {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }
    .wo-meta {
      color: var(--primary);
      font-weight: 700;
      font-size: 13px;
    }
    .wo-card p {
      margin: 0;
      color: var(--muted);
      font-size: 13px;
      line-height: 1.5;
    }
  </style>
  <script>
    window.addEventListener('message', function (ev) {
      if (!ev || !ev.data || ev.data.type !== 'wo-block-resize') return;
      var frames = document.querySelectorAll('iframe');
      for (var i = 0; i < frames.length; i++) {
        if (frames[i].contentWindow === ev.source) {
          var h = Math.max(240, Math.min(1400, Number(ev.data.height) || 540));
          frames[i].style.height = h + 'px';
        }
      }
    });
  </script>
</head>
<body data-domain="${escapeHtml(domain)}">
${sectionsHtml}
</body>
</html>`;
}

export async function getWebsitePageBlocks(
  ctx: TenantRequestContext
): Promise<PageBlock[]> {
  await ensureWebsiteInDb(ctx);

  const records = await prisma.pageBlockRecord.findMany({
    where: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
    orderBy: { order: 'asc' },
  });

  return records.map(mapRecordToEditorBlock);
}

export async function getWebsitePublishStatus(
  ctx: TenantRequestContext
): Promise<SitePublishStatusDto> {
  await ensureWebsiteInDb(ctx);

  const [site, latest] = await Promise.all([
    prisma.website.findFirst({
      where: { id: ctx.websiteId, organizationId: ctx.tenantId },
      select: { status: true },
    }),
    prisma.sitePublishRecord.findFirst({
      where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
      orderBy: { versionNumber: 'desc' },
    }),
  ]);

  const isPublished = Boolean(latest) && site?.status === 'published';

  return {
    status: isPublished ? 'published' : 'draft',
    versionNumber: latest?.versionNumber ?? null,
    publishedAt: latest?.publishedAt.toISOString() ?? null,
    publishedBlocksHash: latest?.blocksHash ?? null,
    publishedBlocksJson: latest?.blocksJson ?? null,
  };
}

export async function saveWebsitePageBlocks(
  ctx: TenantRequestContext,
  rawBlocks: Array<{
    id: string;
    type: NormalizedPageBlock['type'];
    visible: boolean;
    props: NormalizedPageBlock['props'];
  }>
): Promise<{ savedCount: number; blocks: PageBlock[] }> {
  await ensureWebsiteInDb(ctx);

  const sanitizedBlocks = rawBlocks.map((blk, idx) =>
    sanitizeBlock({
      externalId: blk.id,
      type: blk.type,
      order: idx,
      visible: blk.visible,
      props: blk.props,
    })
  );

  const seenIds = new Set<string>();
  const uniqueBlocks: NormalizedPageBlock[] = [];
  for (const blk of sanitizedBlocks) {
    let extId = blk.externalId || `blk-${blk.type}-${blk.order}`;
    let suffix = 2;
    while (seenIds.has(extId)) {
      extId = `${blk.externalId}-${suffix++}`;
    }
    seenIds.add(extId);
    uniqueBlocks.push({ ...blk, externalId: extId });
  }

  await prisma.$transaction(async (tx) => {
    const existing = await tx.pageBlockRecord.findMany({
      where: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
      },
    });
    const existingByExt = new Map(existing.map((r) => [r.externalId, r]));
    const keptExtIds = new Set(uniqueBlocks.map((b) => b.externalId));

    const toDeleteIds = existing
      .filter((r) => !keptExtIds.has(r.externalId))
      .map((r) => r.id);

    if (toDeleteIds.length > 0) {
      await tx.pageBlockRecord.deleteMany({
        where: {
          id: { in: toDeleteIds },
          tenantId: ctx.tenantId,
          websiteId: ctx.websiteId,
        },
      });
    }

    for (const blk of uniqueBlocks) {
      const propsJson = JSON.stringify(blk.props);
      const contentHash = sha256Hex(
        `${blk.type}:${blk.order}:${blk.visible}:${propsJson}`
      );
      const prev = existingByExt.get(blk.externalId);
      if (!prev) {
        await tx.pageBlockRecord.create({
          data: {
            tenantId: ctx.tenantId,
            websiteId: ctx.websiteId,
            externalId: blk.externalId,
            type: blk.type,
            order: blk.order,
            visible: blk.visible,
            propsJson,
            contentHash,
          },
        });
      } else {
        await tx.pageBlockRecord.update({
          where: { id: prev.id },
          data: {
            type: blk.type,
            order: blk.order,
            visible: blk.visible,
            propsJson,
            contentHash,
          },
        });
      }
    }

    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'PAGE_BLOCKS_SAVE',
        packageHash: sha256Hex(JSON.stringify(uniqueBlocks)).slice(0, 16),
        sectionsJson: JSON.stringify(['pages']),
        result: 'SUCCESS',
        details: `${uniqueBlocks.length} səhifə bloku (${
          uniqueBlocks.filter((b) => b.props.codeEnabled).length
        } xüsusi kodlu) yadda saxlanıldı.`,
      },
    });
  });

  const persisted = await getWebsitePageBlocks(ctx);
  return {
    savedCount: persisted.length,
    blocks: persisted,
  };
}

export async function publishWebsiteSite(
  ctx: TenantRequestContext,
  rawBlocks: Array<{
    id: string;
    type: NormalizedPageBlock['type'];
    visible: boolean;
    props: NormalizedPageBlock['props'];
  }>
): Promise<SitePublishResultDto> {
  const { blocks: persistedBlocks } = await saveWebsitePageBlocks(ctx, rawBlocks);
  validateBlocksServer(persistedBlocks);

  const snapshot = await loadWebsiteSnapshot(ctx.tenantId, ctx.websiteId);
  const canonicalJson = canonicalBlocksJson(persistedBlocks);
  const blocksHash = sha256Hex(canonicalJson);

  const latestPublish = await prisma.sitePublishRecord.findFirst({
    where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
    orderBy: { versionNumber: 'desc' },
  });
  const nextVersion = (latestPublish?.versionNumber ?? 0) + 1;

  const publishedHtml = buildPublishedStaticHtml(
    snapshot.website.name,
    snapshot.website.domain,
    persistedBlocks,
    snapshot.data.theme
  );

  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  const createdPublish = await prisma.$transaction(async (tx) => {
    await tx.importBackup.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        packageName: `Pre-Publish v${nextVersion}`,
        packageHash: blocksHash,
        sectionsJson: JSON.stringify(['pages']),
        snapshotJson: JSON.stringify(snapshot.data),
        createdBy: ctx.actorName,
        expiresAt,
      },
    });

    const pub = await tx.sitePublishRecord.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        versionNumber: nextVersion,
        status: 'PUBLISHED',
        blocksHash,
        blocksJson: canonicalJson,
        publishedHtml,
        publishedBy: ctx.actorName,
      },
    });

    await tx.website.update({
      where: { id: ctx.websiteId },
      data: { status: 'published' },
    });

    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'SITE_PUBLISH',
        packageHash: blocksHash.slice(0, 16),
        sectionsJson: JSON.stringify(['pages']),
        result: 'SUCCESS',
        details: `Sayt v${nextVersion} yayımlandı (${persistedBlocks.filter((b) => b.visible).length} blok).`,
      },
    });

    return pub;
  });

  let deployHookStatus: SitePublishResultDto['deployHookStatus'] = 'skipped';
  const hookUrl = process.env.PUBLISH_DEPLOY_HOOK_URL?.trim();
  if (hookUrl) {
    try {
      await validateExternalAssetUrl(hookUrl);
      const hookRes = await fetch(hookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: ctx.tenantId,
          websiteId: ctx.websiteId,
          domain: snapshot.website.domain,
          versionNumber: nextVersion,
          blocksHash,
          publishedAt: createdPublish.publishedAt.toISOString(),
        }),
        signal: AbortSignal.timeout(5000),
      });
      deployHookStatus = hookRes.ok ? 'triggered' : 'failed';
    } catch {
      deployHookStatus = 'failed';
    }
  }

  return {
    publishId: createdPublish.id,
    versionNumber: nextVersion,
    status: 'published',
    publishedAt: createdPublish.publishedAt.toISOString(),
    blocksHash,
    blocks: persistedBlocks,
    publishedHtml,
    deployHookStatus,
  };
}

export async function getLatestPublishedSite(
  ctx: TenantRequestContext
): Promise<{
  versionNumber: number;
  publishedAt: string;
  publishedHtml: string;
  status: string;
} | null> {
  await ensureWebsiteInDb(ctx);

  const latest = await prisma.sitePublishRecord.findFirst({
    where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
    orderBy: { versionNumber: 'desc' },
  });

  if (!latest) return null;

  return {
    versionNumber: latest.versionNumber,
    publishedAt: latest.publishedAt.toISOString(),
    publishedHtml: latest.publishedHtml,
    status: latest.status,
  };
}
