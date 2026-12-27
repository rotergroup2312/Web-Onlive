import fs from 'node:fs/promises';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { ZipArchive } from 'archiver';
import { prisma } from '../db/prisma';
import {
  ASSETS_STORAGE_ROOT,
  buildDefaultThemeTokens,
  ensureWebsiteInDb,
} from '../db/bootstrap';
import type { TenantRequestContext } from '../security/middleware';
import { hashTenantId, sha256Hex, signManifest } from '../security/signing';
import { safeFetchExternalAsset } from '../security/ssrf';
import { sanitizeSvgBuffer } from '../security/sanitizer';
import { computeNextWeeklyRunAt } from './backupScheduleMath';
import {
  ALL_PACKAGE_SECTIONS,
  THEME_ONLY_SECTIONS,
  type IntegrationsPayload,
  type MenuCategoryPayload,
  type MenuItemPayload,
  type NormalizedPackageData,
  type NormalizedPageBlock,
  type PackageAssetEntry,
  type PackageManifest,
  type PackageScope,
  type PackageSection,
  type SettingsPayload,
  type SplashConfigPayload,
  type ThemeDesignTokens,
} from '../../lib/package-schema/types';
import {
  CURRENT_FORMAT_VERSION,
  CURRENT_PLATFORM_VERSION,
} from '../../lib/package-schema/schemas';

export interface WebsiteSnapshot {
  website: {
    id: string;
    organizationId: string;
    name: string;
    domain: string;
    status: string;
    categoryId: string;
    subCategoryId: string;
    activeThemeVersionId: string | null;
  };
  data: NormalizedPackageData;
  assetUrlToId: Map<string, string>;
}

function makeExportSlug(siteName: string): string {
  const cleaned = siteName
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'weblive-site';
}

function formatCompactTimestamp(d = new Date()): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}${mm}${dd}-${hh}${min}`;
}

export function resolveExportSections(
  scope: PackageScope,
  requested?: PackageSection[]
): PackageSection[] {
  const base = scope === 'theme-only' ? [...THEME_ONLY_SECTIONS] : [...ALL_PACKAGE_SECTIONS];
  if (!requested || requested.length === 0) return base;
  const filtered = requested.filter((s) => base.includes(s));
  return filtered.length > 0 ? filtered : base;
}

export async function loadWebsiteSnapshot(
  tenantId: string,
  websiteId: string
): Promise<WebsiteSnapshot> {
  const site = await prisma.website.findFirst({
    where: { id: websiteId, organizationId: tenantId },
    include: {
      activeTheme: true,
      pageBlocks: { orderBy: { order: 'asc' } },
      splashConfig: true,
      menuCategories: { orderBy: { order: 'asc' } },
      menuItems: { orderBy: { order: 'asc' } },
      siteSettings: true,
      siteIntegration: true,
    },
  });

  if (!site) {
    throw new Error('Sayt və ya təşkilat tapılmadı');
  }

  const assets = await prisma.assetRecord.findMany({
    where: { tenantId, websiteId },
  });

  const assetById = new Map(assets.map((a) => [a.id, a]));
  const assetUrlToId = new Map<string, string>();
  for (const a of assets) {
    assetUrlToId.set(`/api/assets/${tenantId}/${a.id}`, a.id);
    if (a.originalUrl) assetUrlToId.set(a.originalUrl, a.id);
  }

  const theme: ThemeDesignTokens = site.activeTheme
    ? (JSON.parse(site.activeTheme.data) as ThemeDesignTokens)
    : buildDefaultThemeTokens('modern', `${site.name} Theme`);

  const blocks: NormalizedPageBlock[] = site.pageBlocks.map((b) => ({
    externalId: b.externalId,
    type: b.type as NormalizedPageBlock['type'],
    order: b.order,
    visible: b.visible,
    props: JSON.parse(b.propsJson) as NormalizedPageBlock['props'],
  }));

  const splash: SplashConfigPayload = site.splashConfig
    ? {
        enabled: site.splashConfig.enabled,
        durationMs: site.splashConfig.durationMs,
        logoUrl: site.splashConfig.logoAssetId
          ? `/api/assets/${tenantId}/${site.splashConfig.logoAssetId}`
          : undefined,
        backgroundColor: site.splashConfig.backgroundColor,
        accentColor: site.splashConfig.accentColor,
        headline: site.splashConfig.headline,
        subheadline: site.splashConfig.subheadline,
        animation: site.splashConfig.animation as SplashConfigPayload['animation'],
      }
    : {
        enabled: true,
        durationMs: 800,
        backgroundColor: '#161311',
        accentColor: '#FF4E00',
        headline: site.name,
        subheadline: '',
        animation: 'fade',
      };

  const catExtByDbId = new Map(site.menuCategories.map((c) => [c.id, c.externalId]));

  const categories: MenuCategoryPayload[] = site.menuCategories.map((c) => ({
    externalId: c.externalId,
    slug: c.slug,
    name: c.name,
    description: c.description,
    order: c.order,
    visible: c.visible,
    imageUrl:
      c.imageAssetId && assetById.has(c.imageAssetId)
        ? `/api/assets/${tenantId}/${c.imageAssetId}`
        : undefined,
  }));

  const items: MenuItemPayload[] = site.menuItems.map((i) => ({
    externalId: i.externalId,
    categoryExternalId: catExtByDbId.get(i.categoryId) || 'cat-default',
    slug: i.slug,
    name: i.name,
    description: i.description,
    price: i.price,
    currency: i.currency,
    available: i.available,
    order: i.order,
    imageUrl:
      i.imageAssetId && assetById.has(i.imageAssetId)
        ? `/api/assets/${tenantId}/${i.imageAssetId}`
        : undefined,
    tags: JSON.parse(i.tagsJson || '[]') as string[],
  }));

  const settings: SettingsPayload = site.siteSettings
    ? {
        business: JSON.parse(site.siteSettings.businessJson),
        seo: JSON.parse(site.siteSettings.seoJson),
        workingHours: JSON.parse(site.siteSettings.workingHoursJson),
      }
    : {
        business: {
          name: site.name,
          description: site.description || '',
          city: 'Bakı',
          phone: '',
          email: '',
          address: '',
          categoryId: site.categoryId,
          subCategoryId: site.subCategoryId,
        },
        seo: {
          title: site.name,
          description: site.description || '',
          keywords: [],
        },
        workingHours: {
          timezone: 'Asia/Baku',
          holidays: [],
          schedule: [],
        },
      };

  const integrations: IntegrationsPayload = site.siteIntegration
    ? {
        whatsapp: JSON.parse(site.siteIntegration.whatsappJson),
        social: JSON.parse(site.siteIntegration.socialLinksJson),
        links: JSON.parse(site.siteIntegration.linksJson),
      }
    : {
        whatsapp: { enabled: false, phone: '', defaultMessage: '', branchRouting: [] },
        social: {},
        links: [],
      };

  return {
    website: {
      id: site.id,
      organizationId: site.organizationId,
      name: site.name,
      domain: site.domain,
      status: site.status,
      categoryId: site.categoryId,
      subCategoryId: site.subCategoryId,
      activeThemeVersionId: site.activeThemeVersionId,
    },
    data: {
      theme,
      pages: { blocks },
      splash,
      menu: { categories, items },
      settings,
      integrations,
    },
    assetUrlToId,
  };
}

export async function estimateExportPackage(
  ctx: TenantRequestContext,
  scope: PackageScope,
  requestedSections?: PackageSection[]
) {
  await ensureWebsiteInDb(ctx);
  const sections = resolveExportSections(scope, requestedSections);
  const snapshot = await loadWebsiteSnapshot(ctx.tenantId, ctx.websiteId);
  const assets = await prisma.assetRecord.findMany({
    where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
  });

  const sectionCounts: Record<string, number> = {
    theme: snapshot.data.theme ? 1 : 0,
    pages: snapshot.data.pages?.blocks.length ?? 0,
    splash: snapshot.data.splash ? 1 : 0,
    menu:
      (snapshot.data.menu?.categories.length ?? 0) +
      (snapshot.data.menu?.items.length ?? 0),
    settings: snapshot.data.settings ? 1 : 0,
    integrations: snapshot.data.integrations?.links.length ?? 0,
  };

  let jsonBytes = 512; // manifest base
  for (const section of sections) {
    const payload = snapshot.data[section];
    if (payload) {
      jsonBytes += Buffer.byteLength(JSON.stringify(payload), 'utf8');
    }
  }

  const assetBytes = assets.reduce((sum, a) => sum + a.sizeBytes, 0);

  return {
    websiteName: snapshot.website.name,
    scope,
    sections,
    sectionCounts,
    assetCount: assets.length,
    estimatedBytes: Math.round((jsonBytes + assetBytes) * 0.72),
    uncompressedBytes: jsonBytes + assetBytes,
  };
}

interface ExportBuildResult {
  fileName: string;
  manifest: PackageManifest;
  files: Array<{ name: string; content: Buffer }>;
}

export async function prepareExportFiles(
  ctx: TenantRequestContext,
  options: {
    scope: PackageScope;
    sections?: PackageSection[];
    signPackage?: boolean;
    sourceKind?: 'backup' | 'marketplace';
  }
): Promise<ExportBuildResult> {
  await ensureWebsiteInDb(ctx);
  const sections = resolveExportSections(options.scope, options.sections);
  const snapshot = await loadWebsiteSnapshot(ctx.tenantId, ctx.websiteId);

  const dbAssets = await prisma.assetRecord.findMany({
    where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
  });
  const dbAssetById = new Map(dbAssets.map((a) => [a.id, a]));

  const bundledAssets = new Map<
    string,
    { entry: PackageAssetEntry; buffer: Buffer }
  >();

  async function bundleAndRewriteUrl(rawUrl?: string): Promise<string | undefined> {
    if (!rawUrl) return undefined;
    if (rawUrl.startsWith('asset://')) {
      return rawUrl;
    }

    // Match local tenant asset URL: /api/assets/<tenantId>/<assetId>
    const localMatch = rawUrl.match(/^\/api\/assets\/([^/]+)\/([^/?#]+)/);
    const matchedAssetId =
      localMatch?.[2] || snapshot.assetUrlToId.get(rawUrl) || undefined;

    if (matchedAssetId && dbAssetById.has(matchedAssetId)) {
      const rec = dbAssetById.get(matchedAssetId)!;
      if (!bundledAssets.has(rec.id)) {
        const diskPath = path.join(ASSETS_STORAGE_ROOT, rec.storagePath);
        try {
          const buf = await fs.readFile(diskPath);
          const zipPath = `assets/${rec.id}${rec.ext}`;
          bundledAssets.set(rec.id, {
            entry: {
              assetId: rec.id,
              path: zipPath,
              mimeType: rec.mimeType,
              sha256: sha256Hex(buf),
              sizeBytes: buf.length,
              originalUrl: rawUrl,
            },
            buffer: buf,
          });
        } catch {
          return rawUrl;
        }
      }
      return `asset://${rec.id}`;
    }

    // Optional remote asset download during export (SSRF-guarded)
    if (rawUrl.startsWith('https://') || rawUrl.startsWith('http://')) {
      try {
        const fetched = await safeFetchExternalAsset(rawUrl);
        const ext =
          fetched.mimeType === 'image/png'
            ? '.png'
            : fetched.mimeType === 'image/jpeg'
              ? '.jpg'
              : fetched.mimeType === 'image/webp'
                ? '.webp'
                : fetched.mimeType === 'image/svg+xml'
                  ? '.svg'
                  : fetched.mimeType === 'font/woff2'
                    ? '.woff2'
                    : null;
        if (!ext) return rawUrl;
        const buffer =
          ext === '.svg' ? sanitizeSvgBuffer(fetched.buffer) : fetched.buffer;
        const hash = sha256Hex(buffer);
        const assetId = `ext-${hash.slice(0, 12)}`;
        if (!bundledAssets.has(assetId)) {
          const zipPath = `assets/${assetId}${ext}`;
          bundledAssets.set(assetId, {
            entry: {
              assetId,
              path: zipPath,
              mimeType: fetched.mimeType,
              sha256: hash,
              sizeBytes: buffer.length,
              originalUrl: rawUrl,
            },
            buffer,
          });
        }
        return `asset://${assetId}`;
      } catch {
        // Fallback to keeping sanitized external URL if remote fetch fails
        return rawUrl;
      }
    }

    return rawUrl;
  }

  // Clone selected sections and rewrite asset references to asset://<id>
  const exportData: Record<string, unknown> = {};

  if (sections.includes('theme') && snapshot.data.theme) {
    exportData.theme = structuredClone(snapshot.data.theme);
  }

  if (sections.includes('pages') && snapshot.data.pages) {
    const blocks = [];
    for (const blk of snapshot.data.pages.blocks) {
      const cloned = structuredClone(blk);
      cloned.props.imageUrl = await bundleAndRewriteUrl(cloned.props.imageUrl);
      if (cloned.props.items) {
        for (const item of cloned.props.items) {
          item.imageUrl = await bundleAndRewriteUrl(item.imageUrl);
        }
      }
      blocks.push(cloned);
    }
    exportData.pages = { blocks };
  }

  if (sections.includes('splash') && snapshot.data.splash) {
    const splash = structuredClone(snapshot.data.splash);
    splash.logoUrl = await bundleAndRewriteUrl(splash.logoUrl);
    exportData.splash = splash;
  }

  if (sections.includes('menu') && snapshot.data.menu) {
    const categories = [];
    for (const cat of snapshot.data.menu.categories) {
      const cloned = structuredClone(cat);
      cloned.imageUrl = await bundleAndRewriteUrl(cloned.imageUrl);
      categories.push(cloned);
    }
    const items = [];
    for (const item of snapshot.data.menu.items) {
      const cloned = structuredClone(item);
      cloned.imageUrl = await bundleAndRewriteUrl(cloned.imageUrl);
      items.push(cloned);
    }
    exportData.menu = { categories, items };
  }

  if (sections.includes('settings') && snapshot.data.settings) {
    const settings = structuredClone(snapshot.data.settings);
    settings.seo.ogImageUrl = await bundleAndRewriteUrl(settings.seo.ogImageUrl);
    exportData.settings = settings;
  }

  if (sections.includes('integrations') && snapshot.data.integrations) {
    exportData.integrations = structuredClone(snapshot.data.integrations);
  }

  const files: Array<{ name: string; content: Buffer }> = [];
  const checksums: Record<string, string> = {};

  for (const section of sections) {
    const payload = exportData[section];
    if (payload === undefined) continue;
    const fileName = `${section}.json`;
    const buf = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
    checksums[fileName] = sha256Hex(buf);
    files.push({ name: fileName, content: buf });
  }

  const assetEntries: PackageAssetEntry[] = [];
  for (const { entry, buffer } of bundledAssets.values()) {
    checksums[entry.path] = entry.sha256;
    assetEntries.push(entry);
    files.push({ name: entry.path, content: buffer });
  }

  const manifestBase: Omit<PackageManifest, 'signature'> = {
    formatVersion: CURRENT_FORMAT_VERSION,
    minPlatformVersion: CURRENT_PLATFORM_VERSION,
    createdAt: new Date().toISOString(),
    sourceTenantHash: hashTenantId(ctx.tenantId),
    packageScope: options.scope,
    sourceKind: options.sourceKind ?? 'backup',
    sections,
    checksums,
    assets: assetEntries,
  };

  const manifest: PackageManifest = options.signPackage
    ? { ...manifestBase, signature: signManifest(manifestBase) }
    : manifestBase;

  files.unshift({
    name: 'manifest.json',
    content: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
  });

  const slug = makeExportSlug(snapshot.website.name);
  const sectionTag =
    options.scope === 'theme-only'
      ? 'theme'
      : sections.length === ALL_PACKAGE_SECTIONS.length
        ? 'full'
        : sections.join('-').slice(0, 32);
  const fileName = `${slug}-${sectionTag}-${formatCompactTimestamp()}.weblive`;

  await prisma.packageAuditLog.create({
    data: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      actorName: ctx.actorName,
      actorRole: ctx.actorRole,
      action: 'EXPORT',
      packageHash: sha256Hex(files[0].content),
      sectionsJson: JSON.stringify(sections),
      result: 'SUCCESS',
      details: `${fileName} (${files.length} fayl, ${assetEntries.length} media, imza: ${options.signPackage ? 'Ed25519' : 'yoxdur'})`,
    },
  });

  return { fileName, manifest, files };
}

export async function buildExportZipBuffer(
  ctx: TenantRequestContext,
  options: {
    scope: PackageScope;
    sections?: PackageSection[];
    signPackage?: boolean;
    sourceKind?: 'backup' | 'marketplace';
  }
): Promise<{ fileName: string; buffer: Buffer; manifest: PackageManifest }> {
  const prepared = await prepareExportFiles(ctx, options);

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const archive = new ZipArchive({ zlib: { level: 6 } });
    const stream = new PassThrough();
    const chunks: Buffer[] = [];

    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
    archive.on('error', reject);

    archive.pipe(stream);
    for (const f of prepared.files) {
      archive.append(f.content, { name: f.name });
    }
    archive.finalize();
  });

  return {
    fileName: prepared.fileName,
    buffer,
    manifest: prepared.manifest,
  };
}

export async function getExportSchedule(ctx: TenantRequestContext) {
  await ensureWebsiteInDb(ctx);
  const schedule = await prisma.exportSchedule.findUnique({
    where: { websiteId: ctx.websiteId },
  });
  if (!schedule) {
    return {
      enabled: false,
      cadence: 'WEEKLY',
      dayOfWeek: 0,
      runHour: 3,
      timezone: 'Asia/Baku',
      retentionCount: 8,
      scope: 'full' as PackageScope,
      sections: [...ALL_PACKAGE_SECTIONS],
      signPackage: true,
      nextRunAt: null,
      lastRunAt: null,
      lastStatus: 'IDLE',
      lastError: null,
    };
  }
  return {
    enabled: schedule.enabled,
    cadence: schedule.cadence,
    dayOfWeek: schedule.dayOfWeek,
    runHour: schedule.runHour,
    timezone: schedule.timezone,
    retentionCount: schedule.retentionCount,
    scope: schedule.scope as PackageScope,
    sections: JSON.parse(schedule.sectionsJson || '[]') as PackageSection[],
    signPackage: schedule.signPackage,
    nextRunAt: schedule.nextRunAt?.toISOString() ?? null,
    lastRunAt: schedule.lastRunAt?.toISOString() ?? null,
    lastStatus: schedule.lastStatus,
    lastError: schedule.lastError ?? null,
  };
}

export async function updateExportSchedule(
  ctx: TenantRequestContext,
  input: {
    enabled: boolean;
    dayOfWeek?: number;
    runHour?: number;
    timezone?: string;
    retentionCount?: number;
    scope?: PackageScope;
    sections?: PackageSection[];
    signPackage?: boolean;
  }
) {
  await ensureWebsiteInDb(ctx);
  const existing = await prisma.exportSchedule.findUnique({
    where: { websiteId: ctx.websiteId },
  });

  const scope = input.scope ?? (existing?.scope as PackageScope | undefined) ?? 'full';
  const sections = resolveExportSections(
    scope,
    input.sections ??
      (existing?.sectionsJson
        ? (JSON.parse(existing.sectionsJson) as PackageSection[])
        : undefined)
  );
  const dayOfWeek = Math.min(6, Math.max(0, Math.trunc(input.dayOfWeek ?? existing?.dayOfWeek ?? 0)));
  const runHour = Math.min(23, Math.max(0, Math.trunc(input.runHour ?? existing?.runHour ?? 3)));
  const timezone = input.timezone || existing?.timezone || 'Asia/Baku';
  const retentionCount = Math.min(
    52,
    Math.max(1, Math.trunc(input.retentionCount ?? existing?.retentionCount ?? 8))
  );
  const signPackage = input.signPackage ?? existing?.signPackage ?? true;

  const nextRunAt = input.enabled
    ? computeNextWeeklyRunAt({ dayOfWeek, runHour, timezone })
    : null;

  const saved = await prisma.exportSchedule.upsert({
    where: { websiteId: ctx.websiteId },
    update: {
      enabled: input.enabled,
      dayOfWeek,
      runHour,
      timezone,
      retentionCount,
      scope,
      sectionsJson: JSON.stringify(sections),
      signPackage,
      nextRunAt,
    },
    create: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      enabled: input.enabled,
      cadence: 'WEEKLY',
      dayOfWeek,
      runHour,
      timezone,
      retentionCount,
      scope,
      sectionsJson: JSON.stringify(sections),
      signPackage,
      nextRunAt,
      lastStatus: 'IDLE',
    },
  });

  await prisma.packageAuditLog.create({
    data: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      actorName: ctx.actorName,
      actorRole: ctx.actorRole,
      action: 'EXPORT_SCHEDULE_UPDATE',
      sectionsJson: JSON.stringify(sections),
      result: 'SUCCESS',
      details: input.enabled
        ? `Həftəlik avtomatik ehtiyat nüsxə aktiv edildi (${scope}, gün=${dayOfWeek}, saat=${String(runHour).padStart(2, '0')}:00, saxlama=${retentionCount})`
        : 'Həftəlik avtomatik ehtiyat nüsxə söndürüldü',
    },
  });

  return {
    enabled: saved.enabled,
    cadence: saved.cadence,
    dayOfWeek: saved.dayOfWeek,
    runHour: saved.runHour,
    timezone: saved.timezone,
    retentionCount: saved.retentionCount,
    scope: saved.scope as PackageScope,
    sections,
    signPackage: saved.signPackage,
    nextRunAt: saved.nextRunAt?.toISOString() ?? null,
    lastRunAt: saved.lastRunAt?.toISOString() ?? null,
    lastStatus: saved.lastStatus,
    lastError: saved.lastError ?? null,
  };
}
