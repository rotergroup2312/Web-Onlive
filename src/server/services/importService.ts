import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../db/prisma';
import {
  ASSETS_STORAGE_ROOT,
  STAGING_STORAGE_ROOT,
  ensureWebsiteInDb,
} from '../db/bootstrap';
import { HttpApiError, type TenantRequestContext } from '../security/middleware';
import {
  sanitizeHtmlAllowlist,
  sanitizePackageDeep,
  sanitizePlainText,
} from '../security/sanitizer';
import { sha256Hex, verifyManifestSignature } from '../security/signing';
import { inspectAndExtractWeLiveZip } from '../security/zipGuard';
import {
  adaptLegacyV1Json,
  migratePackageToLatest,
} from '../../lib/package-schema/migrations';
import { parseAndValidatePackageSections } from '../../lib/package-schema/schemas';
import {
  ALL_PACKAGE_SECTIONS,
  type ConflictStrategy,
  type ImportSectionResult,
  type NormalizedPackageData,
  type PackageManifest,
  type PackageSection,
  type PackageWarning,
  type SectionDiffCount,
  type SignatureStatus,
  type ThemeDesignTokens,
} from '../../lib/package-schema/types';
import { loadWebsiteSnapshot } from './exportService';

export const jobProgressEmitter = new EventEmitter();
jobProgressEmitter.setMaxListeners(100);

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildSandboxPreviewHtml(
  siteName: string,
  data: NormalizedPackageData
): string {
  const theme = data.theme;
  const bg = theme?.colors.background || '#161311';
  const surface = theme?.colors.surface || 'rgba(28,25,23,0.85)';
  const text = theme?.colors.text || '#F5F2EE';
  const muted = theme?.colors.textMuted || '#A8A29E';
  const primary = theme?.colors.primary || '#FF4E00';
  const accent = theme?.colors.accent || '#FF8C42';
  const border = theme?.colors.border || 'rgba(255,255,255,0.14)';
  const font = theme?.typography.fontFamily || 'system-ui, sans-serif';
  const radius = theme?.radius.lg || '20px';

  const blocksHtml = (data.pages?.blocks ?? [])
    .filter((b) => b.visible)
    .slice(0, 6)
    .map((b) => {
      const heading = escapeHtml(b.props.heading || b.type.toUpperCase());
      const sub = escapeHtml(b.props.subheading || '');
      const cta = b.props.ctaLabel
        ? `<span style="display:inline-block;margin-top:10px;padding:8px 16px;border-radius:12px;background:${escapeHtml(primary)};color:#fff;font-size:12px;font-weight:700;">${escapeHtml(b.props.ctaLabel)}</span>`
        : '';
      const snippet = b.props.htmlSnippet
        ? `<div style="margin-top:8px;font-size:12px;opacity:.9">${sanitizeHtmlAllowlist(b.props.htmlSnippet)}</div>`
        : '';
      return `<section style="background:${escapeHtml(surface)};border:1px solid ${escapeHtml(border)};border-radius:${escapeHtml(radius)};padding:18px;margin-bottom:12px;">
        <div style="font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:${escapeHtml(accent)};font-weight:700;margin-bottom:4px;">${escapeHtml(b.type)}</div>
        <h3 style="margin:0 0 6px;font-size:16px;color:${escapeHtml(text)}">${heading}</h3>
        <p style="margin:0;font-size:13px;color:${escapeHtml(muted)};line-height:1.45">${sub}</p>
        ${snippet}
        ${cta}
      </section>`;
    })
    .join('');

  const menuPreviewHtml =
    data.menu && data.menu.items.length > 0
      ? `<section style="background:${escapeHtml(surface)};border:1px solid ${escapeHtml(border)};border-radius:${escapeHtml(radius)};padding:18px;margin-bottom:12px;">
          <div style="font-size:11px;font-weight:700;color:${escapeHtml(accent)};margin-bottom:8px;">MENYU ÖNİZLƏMƏSİ (${data.menu.items.length} məhsul)</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
            ${data.menu.items
              .slice(0, 4)
              .map(
                (i) => `<div style="padding:10px;border-radius:12px;border:1px solid ${escapeHtml(border)};">
                  <div style="font-size:13px;font-weight:700;color:${escapeHtml(text)}">${escapeHtml(i.name)}</div>
                  <div style="font-size:12px;font-weight:700;color:${escapeHtml(primary)};margin-top:4px;">${escapeHtml(String(i.price))} ${escapeHtml(i.currency)}</div>
                </div>`
              )
              .join('')}
          </div>
        </section>`
      : '';

  return `<!doctype html>
<html lang="az">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 18px;
    background: ${escapeHtml(bg)};
    color: ${escapeHtml(text)};
    font-family: ${escapeHtml(font)}, sans-serif;
  }
</style>
</head>
<body>
  <header style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;margin-bottom:14px;border-radius:${escapeHtml(radius)};background:${escapeHtml(surface)};border:1px solid ${escapeHtml(border)};">
    <div>
      <div style="font-size:14px;font-weight:700;">${escapeHtml(data.settings?.business.name || siteName)}</div>
      <div style="font-size:11px;color:${escapeHtml(muted)};">${escapeHtml(theme?.name || 'Tema Önizləmə')} · ${escapeHtml(theme?.mode || 'system')}</div>
    </div>
    <span style="padding:6px 12px;border-radius:999px;background:${escapeHtml(primary)};color:#fff;font-size:11px;font-weight:700;">Sandbox Preview</span>
  </header>
  ${blocksHtml || `<div style="padding:20px;border-radius:${escapeHtml(radius)};border:1px dashed ${escapeHtml(border)};color:${escapeHtml(muted)};font-size:13px;">Tema tokenləri önizləməyə hazırdır (${escapeHtml(primary)}).</div>`}
  ${menuPreviewHtml}
</body>
</html>`;
}

export async function analyzeUploadedPackage(
  ctx: TenantRequestContext,
  fileName: string,
  fileBuffer: Buffer,
  options?: { trustedPublicKeyPem?: string }
) {
  await ensureWebsiteInDb(ctx);

  const ext = path.extname(fileName).toLowerCase();
  const packageHash = sha256Hex(fileBuffer);
  let manifest: PackageManifest;
  let rawSections: Record<string, unknown>;
  let assetsByPath = new Map<
    string,
    {
      zipPath: string;
      ext: string;
      mimeType: string;
      buffer: Buffer;
      sha256: string;
      sizeBytes: number;
    }
  >();

  if (ext === '.json') {
    if (fileBuffer.length > 25 * 1024 * 1024) {
      throw new HttpApiError(400, 'FILE_TOO_LARGE', 'JSON faylı 25MB limitini aşır');
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(fileBuffer.toString('utf8'));
    } catch {
      throw new HttpApiError(400, 'INVALID_JSON', 'Yüklənmiş JSON faylı oxuna bilmədi');
    }
    const adapted = adaptLegacyV1Json(parsedJson);
    manifest = adapted.manifest as PackageManifest;
    rawSections = { ...adapted };
    delete rawSections.manifest;
  } else if (ext === '.weblive' || ext === '.sitex' || ext === '.zip' || ext === '') {
    const extracted = await inspectAndExtractWeLiveZip(fileBuffer);
    manifest = extracted.manifest;
    rawSections = extracted.rawSections;
    assetsByPath = extracted.assetsByPath;
  } else {
    throw new HttpApiError(
      400,
      'UNSUPPORTED_EXTENSION',
      'Yalnız .weblive, .sitex və ya legacy v1.0 .json faylları qəbul edilir.'
    );
  }

  // Signature check (Ed25519)
  const sigResult = verifyManifestSignature(
    manifest,
    options?.trustedPublicKeyPem
  );
  if (manifest.sourceKind === 'marketplace' && sigResult.status !== 'VALID') {
    throw new HttpApiError(400, 'INVALID_MARKETPLACE_SIGNATURE', sigResult.message);
  }

  const warnings: PackageWarning[] = [];
  if (sigResult.status === 'UNSIGNED') {
    warnings.push({
      code: 'UNSIGNED_PACKAGE',
      section: 'manifest',
      message: sigResult.message,
    });
  } else if (sigResult.status === 'INVALID' || sigResult.status === 'UNTRUSTED_KEY') {
    warnings.push({
      code: 'SIGNATURE_SKIPPED',
      section: 'manifest',
      message: sigResult.message,
    });
  }

  // Version compatibility & migration chain (1.0 -> 1.1 -> 2.0)
  const migration = migratePackageToLatest({
    manifest,
    ...rawSections,
  });
  warnings.push(...migration.warnings);

  const migratedManifest = migration.migrated.manifest as PackageManifest;
  const migratedSections = { ...migration.migrated };
  delete migratedSections.manifest;

  const selectedSections = migratedManifest.sections.filter((s) =>
    ALL_PACKAGE_SECTIONS.includes(s)
  );

  const validated = parseAndValidatePackageSections(
    migratedSections,
    selectedSections
  );
  warnings.push(...validated.warnings);

  const sanitizedData = sanitizePackageDeep(validated.data);

  // Stage extracted assets on disk for Stage C commit (never touch live storage yet)
  const stagingId = `stg-${Date.now()}-${packageHash.slice(0, 8)}`;
  const stagingDir = path.join(STAGING_STORAGE_ROOT, stagingId);
  if (assetsByPath.size > 0) {
    await fs.mkdir(stagingDir, { recursive: true });
    for (const asset of assetsByPath.values()) {
      const target = path.join(stagingDir, path.basename(asset.zipPath));
      await fs.writeFile(target, asset.buffer);
    }
  }

  const recordCounts: Record<string, number> = {
    theme: sanitizedData.theme ? 1 : 0,
    pages: sanitizedData.pages?.blocks.length ?? 0,
    splash: sanitizedData.splash ? 1 : 0,
    menu:
      (sanitizedData.menu?.categories.length ?? 0) +
      (sanitizedData.menu?.items.length ?? 0),
    settings: sanitizedData.settings ? 1 : 0,
    integrations: sanitizedData.integrations?.links.length ?? 0,
  };

  const session = await prisma.importAnalysisSession.create({
    data: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      packageHash,
      fileName: sanitizePlainText(fileName, 180) || 'package.weblive',
      manifestJson: JSON.stringify(migratedManifest),
      normalizedPackageJson: JSON.stringify(sanitizedData),
      stagingDir: assetsByPath.size > 0 ? stagingDir : '',
      signatureStatus: sigResult.status,
      warningsJson: JSON.stringify(warnings),
      conflictsJson: JSON.stringify([]),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });

  await prisma.packageAuditLog.create({
    data: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      actorName: ctx.actorName,
      actorRole: ctx.actorRole,
      action: 'IMPORT_ANALYZE',
      packageHash,
      sectionsJson: JSON.stringify(selectedSections),
      result: 'SUCCESS',
      details: `${session.fileName} · v${migration.fromVersion}→v${migration.toVersion} · imza: ${sigResult.status} · ${warnings.length} xəbərdarlıq`,
    },
  });

  return {
    analysisId: session.id,
    fileName: session.fileName,
    packageHash,
    formatVersion: migratedManifest.formatVersion,
    migratedFrom: migration.fromVersion,
    appliedMigrations: migration.appliedSteps,
    packageScope: migratedManifest.packageScope,
    sourceKind: migratedManifest.sourceKind ?? 'backup',
    signatureStatus: sigResult.status as SignatureStatus,
    signatureMessage: sigResult.message,
    sections: selectedSections,
    recordCounts,
    assetCount: migratedManifest.assets.length,
    warnings,
  };
}

export async function previewImportDiff(
  ctx: TenantRequestContext,
  analysisId: string,
  requestedSections?: PackageSection[]
) {
  const session = await prisma.importAnalysisSession.findFirst({
    where: {
      id: analysisId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });

  if (!session) {
    throw new HttpApiError(404, 'ANALYSIS_NOT_FOUND', 'Analiz sessiyası tapılmadı');
  }
  if (session.expiresAt.getTime() < Date.now()) {
    throw new HttpApiError(410, 'ANALYSIS_EXPIRED', 'Analiz sessiyasının müddəti bitib');
  }

  const manifest = JSON.parse(session.manifestJson) as PackageManifest;
  const incoming = JSON.parse(session.normalizedPackageJson) as NormalizedPackageData;
  const current = await loadWebsiteSnapshot(ctx.tenantId, ctx.websiteId);

  const activeSections = (requestedSections?.length
    ? requestedSections.filter((s) => manifest.sections.includes(s))
    : manifest.sections) as PackageSection[];

  const diffs: SectionDiffCount[] = [];

  for (const section of activeSections) {
    if (section === 'theme' && incoming.theme) {
      const sameTheme =
        JSON.stringify(current.data.theme) === JSON.stringify(incoming.theme);
      diffs.push({
        section: 'theme',
        added: current.data.theme ? 0 : 1,
        updated: current.data.theme && !sameTheme ? 1 : 0,
        deleted: 0,
        unchanged: sameTheme ? 1 : 0,
        conflicts:
          current.data.theme && !sameTheme
            ? [
                {
                  externalId: 'active-theme',
                  existingName: current.data.theme.name,
                  incomingName: incoming.theme.name,
                },
              ]
            : [],
      });
    }

    if (section === 'pages' && incoming.pages) {
      const existingMap = new Map(
        (current.data.pages?.blocks ?? []).map((b) => [b.externalId, b])
      );
      const incomingIds = new Set(incoming.pages.blocks.map((b) => b.externalId));
      let added = 0;
      let updated = 0;
      let unchanged = 0;
      const conflicts: SectionDiffCount['conflicts'] = [];

      for (const blk of incoming.pages.blocks) {
        const prev = existingMap.get(blk.externalId);
        if (!prev) {
          added++;
        } else if (
          sha256Hex(`${prev.type}:${prev.order}:${prev.visible}:${JSON.stringify(prev.props)}`) ===
          sha256Hex(`${blk.type}:${blk.order}:${blk.visible}:${JSON.stringify(blk.props)}`)
        ) {
          unchanged++;
        } else {
          updated++;
          conflicts.push({
            externalId: blk.externalId,
            existingName: prev.props.heading || prev.type,
            incomingName: blk.props.heading || blk.type,
          });
        }
      }
      const deleted = (current.data.pages?.blocks ?? []).filter(
        (b) => !incomingIds.has(b.externalId)
      ).length;

      diffs.push({
        section: 'pages',
        added,
        updated,
        deleted,
        unchanged,
        conflicts,
      });
    }

    if (section === 'splash' && incoming.splash) {
      const same =
        JSON.stringify(current.data.splash) === JSON.stringify(incoming.splash);
      diffs.push({
        section: 'splash',
        added: current.data.splash ? 0 : 1,
        updated: current.data.splash && !same ? 1 : 0,
        deleted: 0,
        unchanged: same ? 1 : 0,
        conflicts: [],
      });
    }

    if (section === 'menu' && incoming.menu) {
      const existingCats = new Map(
        (current.data.menu?.categories ?? []).map((c) => [c.externalId, c])
      );
      const existingCatBySlug = new Map(
        (current.data.menu?.categories ?? []).map((c) => [c.slug, c])
      );
      const existingItems = new Map(
        (current.data.menu?.items ?? []).map((i) => [i.externalId, i])
      );
      const existingItemBySlug = new Map(
        (current.data.menu?.items ?? []).map((i) => [i.slug, i])
      );

      let added = 0;
      let updated = 0;
      let unchanged = 0;
      const conflicts: SectionDiffCount['conflicts'] = [];

      for (const cat of incoming.menu.categories) {
        const prev =
          existingCats.get(cat.externalId) ?? existingCatBySlug.get(cat.slug);
        if (!prev) {
          added++;
        } else if (
          prev.name === cat.name &&
          prev.description === cat.description &&
          prev.order === cat.order
        ) {
          unchanged++;
        } else {
          updated++;
          conflicts.push({
            externalId: cat.externalId,
            slug: cat.slug,
            existingName: prev.name,
            incomingName: cat.name,
          });
        }
      }

      for (const item of incoming.menu.items) {
        const prev =
          existingItems.get(item.externalId) ?? existingItemBySlug.get(item.slug);
        if (!prev) {
          added++;
        } else if (
          prev.name === item.name &&
          prev.price === item.price &&
          prev.description === item.description
        ) {
          unchanged++;
        } else {
          updated++;
          conflicts.push({
            externalId: item.externalId,
            slug: item.slug,
            existingName: prev.name,
            incomingName: item.name,
          });
        }
      }

      const incomingCatIds = new Set(incoming.menu.categories.map((c) => c.externalId));
      const incomingItemIds = new Set(incoming.menu.items.map((i) => i.externalId));
      const deleted =
        (current.data.menu?.categories ?? []).filter(
          (c) => !incomingCatIds.has(c.externalId)
        ).length +
        (current.data.menu?.items ?? []).filter(
          (i) => !incomingItemIds.has(i.externalId)
        ).length;

      diffs.push({
        section: 'menu',
        added,
        updated,
        deleted,
        unchanged,
        conflicts: conflicts.slice(0, 30),
      });
    }

    if (section === 'settings' && incoming.settings) {
      const same =
        JSON.stringify(current.data.settings) === JSON.stringify(incoming.settings);
      diffs.push({
        section: 'settings',
        added: 0,
        updated: same ? 0 : 1,
        deleted: 0,
        unchanged: same ? 1 : 0,
        conflicts: [],
      });
    }

    if (section === 'integrations' && incoming.integrations) {
      const same =
        JSON.stringify(current.data.integrations) ===
        JSON.stringify(incoming.integrations);
      diffs.push({
        section: 'integrations',
        added: 0,
        updated: same ? 0 : 1,
        deleted: 0,
        unchanged: same ? 1 : 0,
        conflicts: [],
      });
    }
  }

  return {
    analysisId: session.id,
    websiteName: current.website.name,
    signatureStatus: session.signatureStatus as SignatureStatus,
    warnings: JSON.parse(session.warningsJson) as PackageWarning[],
    diffs,
    previewHtml: buildSandboxPreviewHtml(current.website.name, incoming),
  };
}

function remapAssetUrl(
  url: string | undefined,
  assetUrlMap: Map<string, string>
): string | undefined {
  if (!url) return undefined;
  if (assetUrlMap.has(url)) return assetUrlMap.get(url);
  if (url.startsWith('asset://')) {
    const id = url.slice('asset://'.length);
    return assetUrlMap.get(`asset://${id}`) ?? url;
  }
  return url;
}

async function resolveUniqueSlug(
  existingSlugs: Set<string>,
  desiredSlug: string,
  strategy: ConflictStrategy
): Promise<string> {
  const base = desiredSlug || 'item';
  if (!existingSlugs.has(base) || strategy !== 'rename') {
    existingSlugs.add(base);
    return base;
  }
  let counter = 2;
  while (existingSlugs.has(`${base}-${counter}`)) {
    counter++;
  }
  const unique = `${base}-${counter}`;
  existingSlugs.add(unique);
  return unique;
}

export interface ApplyJobOptions {
  analysisId: string;
  strategy: ConflictStrategy;
  clearMissing: boolean;
  sections?: PackageSection[];
}

function emitJobProgress(jobId: string, payload: Record<string, unknown>) {
  jobProgressEmitter.emit(jobId, payload);
}

export async function runImportJobById(
  ctx: TenantRequestContext,
  jobId: string,
  options: ApplyJobOptions
) {
  const updateProgress = async (progress: number, currentStep: string) => {
    await prisma.importJob.update({
      where: { id: jobId },
      data: { status: 'RUNNING', progress, currentStep },
    });
    emitJobProgress(jobId, { jobId, status: 'RUNNING', progress, currentStep });
  };

  try {
    const session = await prisma.importAnalysisSession.findFirst({
      where: {
        id: options.analysisId,
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
      },
    });
    if (!session) {
      throw new Error('Analiz sessiyası tapılmadı');
    }

    const manifest = JSON.parse(session.manifestJson) as PackageManifest;
    const incoming = JSON.parse(
      session.normalizedPackageJson
    ) as NormalizedPackageData;
    const selectedSections = (options.sections?.length
      ? options.sections.filter((s) => manifest.sections.includes(s))
      : manifest.sections) as PackageSection[];

    await updateProgress(10, 'backup_snapshot');

    // Step 1: Capture full backup snapshot BEFORE mutating anything
    const preSnapshot = await loadWebsiteSnapshot(ctx.tenantId, ctx.websiteId);
    const themeVersionsBefore = await prisma.themeVersion.findMany({
      where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
    });

    const fullBackupPayload = {
      activeThemeVersionId: preSnapshot.website.activeThemeVersionId,
      themeVersions: themeVersionsBefore,
      data: preSnapshot.data,
    };

    // Step 2: Copy staged assets into tenant storage & prepare URL remap table
    await updateProgress(25, 'assets_upload');
    const assetUrlMap = new Map<string, string>();
    const assetDbIdByExternalId = new Map<string, string>();

    if (manifest.assets.length > 0 && session.stagingDir) {
      const tenantAssetDir = path.join(ASSETS_STORAGE_ROOT, ctx.tenantId);
      await fs.mkdir(tenantAssetDir, { recursive: true });

      for (const assetMeta of manifest.assets) {
        const stagedFile = path.join(
          session.stagingDir,
          path.basename(assetMeta.path)
        );
        let buf: Buffer;
        try {
          buf = await fs.readFile(stagedFile);
        } catch {
          continue;
        }
        const ext = path.extname(assetMeta.path).toLowerCase() || '.bin';
        const existingRec = await prisma.assetRecord.findUnique({
          where: {
            tenantId_websiteId_externalId: {
              tenantId: ctx.tenantId,
              websiteId: ctx.websiteId,
              externalId: assetMeta.assetId,
            },
          },
        });
        const newAssetId =
          existingRec?.id ??
          `ast-${ctx.websiteId.slice(-6)}-${sha256Hex(`${ctx.tenantId}:${assetMeta.assetId}:${assetMeta.sha256}`).slice(0, 12)}`;
        const relPath = path.join(ctx.tenantId, `${newAssetId}${ext}`);
        await fs.writeFile(path.join(ASSETS_STORAGE_ROOT, relPath), buf);

        await prisma.assetRecord.upsert({
          where: {
            tenantId_websiteId_externalId: {
              tenantId: ctx.tenantId,
              websiteId: ctx.websiteId,
              externalId: assetMeta.assetId,
            },
          },
          update: {
            storagePath: relPath,
            mimeType: assetMeta.mimeType,
            ext,
            sizeBytes: buf.length,
            sha256: sha256Hex(buf),
          },
          create: {
            id: newAssetId,
            tenantId: ctx.tenantId,
            websiteId: ctx.websiteId,
            externalId: assetMeta.assetId,
            originalUrl: assetMeta.originalUrl || '',
            storagePath: relPath,
            mimeType: assetMeta.mimeType,
            ext,
            sizeBytes: buf.length,
            sha256: sha256Hex(buf),
          },
        });

        const servedUrl = `/api/assets/${ctx.tenantId}/${newAssetId}`;
        assetUrlMap.set(`asset://${assetMeta.assetId}`, servedUrl);
        if (assetMeta.originalUrl) {
          assetUrlMap.set(assetMeta.originalUrl, servedUrl);
        }
        assetDbIdByExternalId.set(assetMeta.assetId, newAssetId);
      }
    }

    await updateProgress(45, 'transaction_apply');

    const sectionResults: ImportSectionResult[] = [];
    let backupId = '';

    // Step 3: Atomic Prisma transaction for all DB writes
    await prisma.$transaction(
      async (tx) => {
        const createdBackup = await tx.importBackup.create({
          data: {
            tenantId: ctx.tenantId,
            websiteId: ctx.websiteId,
            packageHash: session.packageHash,
            packageName: session.fileName,
            sectionsJson: JSON.stringify(selectedSections),
            snapshotJson: JSON.stringify(fullBackupPayload),
            status: 'ACTIVE',
            expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            createdBy: ctx.actorName,
          },
        });
        backupId = createdBackup.id;

        // 3A. ThemeVersion (Single Source of Truth)
        if (selectedSections.includes('theme') && incoming.theme) {
          const site = await tx.website.findUnique({
            where: { id: ctx.websiteId },
          });
          if (options.strategy === 'skip' && site?.activeThemeVersionId) {
            sectionResults.push({
              section: 'theme',
              status: 'skipped',
              created: 0,
              updated: 0,
              skipped: 1,
              deleted: 0,
              warnings: ['Mövcud aktiv tema "skip" strategiyasına görə qorundu'],
            });
          } else {
            const agg = await tx.themeVersion.aggregate({
              where: { websiteId: ctx.websiteId },
              _max: { versionNumber: true },
            });
            const nextVer = (agg._max.versionNumber ?? 0) + 1;

            await tx.themeVersion.updateMany({
              where: { websiteId: ctx.websiteId, status: 'PUBLISHED' },
              data: { status: 'ARCHIVED' },
            });

            const finalTokens: ThemeDesignTokens =
              options.strategy === 'merge' && preSnapshot.data.theme
                ? {
                    ...preSnapshot.data.theme,
                    ...incoming.theme,
                    colors: {
                      ...preSnapshot.data.theme.colors,
                      ...incoming.theme.colors,
                    },
                    typography: {
                      ...preSnapshot.data.theme.typography,
                      ...incoming.theme.typography,
                    },
                    customCssVars: {
                      ...preSnapshot.data.theme.customCssVars,
                      ...incoming.theme.customCssVars,
                    },
                  }
                : incoming.theme;

            const newTheme = await tx.themeVersion.create({
              data: {
                tenantId: ctx.tenantId,
                websiteId: ctx.websiteId,
                versionNumber: nextVer,
                name: finalTokens.name,
                data: JSON.stringify(finalTokens),
                status: 'PUBLISHED',
                source:
                  manifest.sourceKind === 'marketplace' ? 'MARKETPLACE' : 'IMPORT',
                createdBy: ctx.actorName,
                publishedAt: new Date(),
              },
            });

            await tx.website.update({
              where: { id: ctx.websiteId },
              data: { activeThemeVersionId: newTheme.id },
            });

            sectionResults.push({
              section: 'theme',
              status: 'success',
              created: 1,
              updated: 0,
              skipped: 0,
              deleted: 0,
              warnings: [],
            });
          }
        }

        // 3B. Page Blocks (idempotent upsert by websiteId + externalId)
        if (selectedSections.includes('pages') && incoming.pages) {
          const existingBlocks = await tx.pageBlockRecord.findMany({
            where: { websiteId: ctx.websiteId },
          });
          const existingByExt = new Map(
            existingBlocks.map((b) => [b.externalId, b])
          );

          let created = 0;
          let updated = 0;
          let skipped = 0;
          let deleted = 0;
          const keptIds = new Set<string>();

          for (const rawBlk of incoming.pages.blocks) {
            const blk = structuredClone(rawBlk);
            blk.props.imageUrl = remapAssetUrl(blk.props.imageUrl, assetUrlMap);
            if (blk.props.items) {
              for (const item of blk.props.items) {
                item.imageUrl = remapAssetUrl(item.imageUrl, assetUrlMap);
              }
            }

            let targetExtId = blk.externalId;
            const existing = existingByExt.get(targetExtId);

            if (existing && options.strategy === 'skip') {
              keptIds.add(targetExtId);
              skipped++;
              continue;
            }
            if (existing && options.strategy === 'rename') {
              let n = 2;
              while (existingByExt.has(`${targetExtId}-${n}`)) n++;
              targetExtId = `${targetExtId}-${n}`;
            }

            const propsJson = JSON.stringify(blk.props);
            const contentHash = sha256Hex(
              `${blk.type}:${blk.order}:${blk.visible}:${propsJson}`
            );
            keptIds.add(targetExtId);

            if (!existing || targetExtId !== blk.externalId) {
              await tx.pageBlockRecord.create({
                data: {
                  tenantId: ctx.tenantId,
                  websiteId: ctx.websiteId,
                  externalId: targetExtId,
                  type: blk.type,
                  order: blk.order,
                  visible: blk.visible,
                  propsJson,
                  contentHash,
                },
              });
              created++;
            } else if (existing.contentHash === contentHash) {
              skipped++;
            } else {
              const mergedProps =
                options.strategy === 'merge'
                  ? { ...JSON.parse(existing.propsJson), ...blk.props }
                  : blk.props;
              await tx.pageBlockRecord.update({
                where: { id: existing.id },
                data: {
                  type: blk.type,
                  order: blk.order,
                  visible: blk.visible,
                  propsJson: JSON.stringify(mergedProps),
                  contentHash,
                },
              });
              updated++;
            }
          }

          if (options.clearMissing) {
            const toDelete = existingBlocks
              .filter((b) => !keptIds.has(b.externalId))
              .map((b) => b.id);
            if (toDelete.length > 0) {
              await tx.pageBlockRecord.deleteMany({
                where: { id: { in: toDelete } },
              });
              deleted = toDelete.length;
            }
          }

          sectionResults.push({
            section: 'pages',
            status: 'success',
            created,
            updated,
            skipped,
            deleted,
            warnings: [],
          });
        }

        // 3C. Splash Config
        if (selectedSections.includes('splash') && incoming.splash) {
          const existing = await tx.splashConfigRecord.findUnique({
            where: { websiteId: ctx.websiteId },
          });
          if (existing && options.strategy === 'skip') {
            sectionResults.push({
              section: 'splash',
              status: 'skipped',
              created: 0,
              updated: 0,
              skipped: 1,
              deleted: 0,
              warnings: [],
            });
          } else {
            const rawAssetRef = incoming.splash.logoUrl?.startsWith('asset://')
              ? incoming.splash.logoUrl.slice('asset://'.length)
              : undefined;
            const logoAssetId = rawAssetRef
              ? assetDbIdByExternalId.get(rawAssetRef) ?? existing?.logoAssetId ?? null
              : existing?.logoAssetId ?? null;
            const hash = sha256Hex(JSON.stringify(incoming.splash));

            await tx.splashConfigRecord.upsert({
              where: { websiteId: ctx.websiteId },
              update: {
                enabled: incoming.splash.enabled,
                durationMs: incoming.splash.durationMs,
                logoAssetId,
                backgroundColor: incoming.splash.backgroundColor,
                accentColor: incoming.splash.accentColor,
                headline: incoming.splash.headline,
                subheadline: incoming.splash.subheadline,
                animation: incoming.splash.animation,
                contentHash: hash,
              },
              create: {
                tenantId: ctx.tenantId,
                websiteId: ctx.websiteId,
                enabled: incoming.splash.enabled,
                durationMs: incoming.splash.durationMs,
                logoAssetId,
                backgroundColor: incoming.splash.backgroundColor,
                accentColor: incoming.splash.accentColor,
                headline: incoming.splash.headline,
                subheadline: incoming.splash.subheadline,
                animation: incoming.splash.animation,
                contentHash: hash,
              },
            });

            sectionResults.push({
              section: 'splash',
              status: 'success',
              created: existing ? 0 : 1,
              updated: existing ? 1 : 0,
              skipped: 0,
              deleted: 0,
              warnings: [],
            });
          }
        }

        // 3D. Menu Categories & Items (supports 5,000+ items cleanly with idempotent upsert)
        if (selectedSections.includes('menu') && incoming.menu) {
          const existingCats = await tx.menuCategoryRecord.findMany({
            where: { websiteId: ctx.websiteId },
          });
          const existingItems = await tx.menuItemRecord.findMany({
            where: { websiteId: ctx.websiteId },
          });

          const catByExt = new Map(existingCats.map((c) => [c.externalId, c]));
          const catSlugSet = new Set(existingCats.map((c) => c.slug));
          const extToDbCatId = new Map<string, string>();
          for (const c of existingCats) {
            extToDbCatId.set(c.externalId, c.id);
          }

          let created = 0;
          let updated = 0;
          let skipped = 0;
          let deleted = 0;
          const keptCatExtIds = new Set<string>();

          for (const cat of incoming.menu.categories) {
            const existing = catByExt.get(cat.externalId);
            const imgAssetExt = cat.imageUrl?.startsWith('asset://')
              ? cat.imageUrl.slice('asset://'.length)
              : undefined;
            const imageAssetId = imgAssetExt
              ? assetDbIdByExternalId.get(imgAssetExt) ?? null
              : null;

            if (existing && options.strategy === 'skip') {
              keptCatExtIds.add(existing.externalId);
              extToDbCatId.set(cat.externalId, existing.id);
              skipped++;
              continue;
            }

            let targetExtId = cat.externalId;
            let targetSlug = cat.slug;
            if (existing && options.strategy === 'rename') {
              let n = 2;
              while (catByExt.has(`${targetExtId}-${n}`)) n++;
              targetExtId = `${targetExtId}-${n}`;
              targetSlug = await resolveUniqueSlug(catSlugSet, cat.slug, 'rename');
            } else if (!existing && catSlugSet.has(cat.slug)) {
              targetSlug = await resolveUniqueSlug(catSlugSet, cat.slug, options.strategy);
            } else {
              catSlugSet.add(targetSlug);
            }

            const hash = sha256Hex(
              JSON.stringify({
                name: cat.name,
                slug: targetSlug,
                description: cat.description,
                order: cat.order,
                visible: cat.visible,
              })
            );

            keptCatExtIds.add(targetExtId);

            if (!existing || targetExtId !== cat.externalId) {
              const rec = await tx.menuCategoryRecord.create({
                data: {
                  tenantId: ctx.tenantId,
                  websiteId: ctx.websiteId,
                  externalId: targetExtId,
                  slug: targetSlug,
                  name: cat.name,
                  description: cat.description,
                  order: cat.order,
                  visible: cat.visible,
                  imageAssetId,
                  contentHash: hash,
                },
              });
              extToDbCatId.set(cat.externalId, rec.id);
              created++;
            } else if (existing.contentHash === hash) {
              skipped++;
            } else {
              await tx.menuCategoryRecord.update({
                where: { id: existing.id },
                data: {
                  slug: targetSlug,
                  name: cat.name,
                  description: cat.description,
                  order: cat.order,
                  visible: cat.visible,
                  imageAssetId: imageAssetId ?? existing.imageAssetId,
                  contentHash: hash,
                },
              });
              updated++;
            }
          }

          // Fallback category if an item references an unknown categoryExternalId
          let fallbackCatId = Array.from(extToDbCatId.values())[0];
          if (!fallbackCatId && incoming.menu.items.length > 0) {
            const fb = await tx.menuCategoryRecord.create({
              data: {
                tenantId: ctx.tenantId,
                websiteId: ctx.websiteId,
                externalId: 'cat-default',
                slug: 'umumi',
                name: 'Ümumi',
                description: '',
                order: 0,
                visible: true,
                contentHash: sha256Hex('cat-default'),
              },
            });
            fallbackCatId = fb.id;
            keptCatExtIds.add('cat-default');
          }

          const itemByExt = new Map(existingItems.map((i) => [i.externalId, i]));
          const itemBySlug = new Map(existingItems.map((i) => [i.slug, i]));
          const itemSlugSet = new Set(existingItems.map((i) => i.slug));
          const keptItemExtIds = new Set<string>();

          const itemsToInsert: Array<{
            tenantId: string;
            websiteId: string;
            categoryId: string;
            externalId: string;
            slug: string;
            name: string;
            description: string;
            price: number;
            currency: string;
            available: boolean;
            order: number;
            imageAssetId: string | null;
            tagsJson: string;
            contentHash: string;
          }> = [];

          for (const item of incoming.menu.items) {
            const existingByExt = itemByExt.get(item.externalId);
            const existingBySlug = itemBySlug.get(item.slug);
            const matched = existingByExt ?? (options.strategy !== 'rename' ? existingBySlug : undefined);
            const categoryId =
              extToDbCatId.get(item.categoryExternalId) ?? fallbackCatId;
            const imgAssetExt = item.imageUrl?.startsWith('asset://')
              ? item.imageUrl.slice('asset://'.length)
              : undefined;
            const imageAssetId = imgAssetExt
              ? assetDbIdByExternalId.get(imgAssetExt) ?? null
              : null;

            if (matched && options.strategy === 'skip') {
              keptItemExtIds.add(matched.externalId);
              skipped++;
              continue;
            }

            let targetExtId = item.externalId;
            let targetSlug = item.slug;

            if (
              (existingByExt || existingBySlug) &&
              options.strategy === 'rename'
            ) {
              if (existingByExt) {
                let n = 2;
                while (itemByExt.has(`${targetExtId}-${n}`)) n++;
                targetExtId = `${targetExtId}-${n}`;
              }
              targetSlug = await resolveUniqueSlug(itemSlugSet, item.slug, 'rename');
            } else if (!matched && itemSlugSet.has(item.slug)) {
              targetSlug = await resolveUniqueSlug(
                itemSlugSet,
                item.slug,
                options.strategy
              );
            } else {
              itemSlugSet.add(targetSlug);
            }

            const tagsJson = JSON.stringify(item.tags);
            const hash = sha256Hex(
              `${item.name}:${targetSlug}:${item.description}:${item.price}:${item.currency}:${item.available}:${item.order}:${tagsJson}`
            );

            if (!matched) {
              keptItemExtIds.add(targetExtId);
              itemsToInsert.push({
                tenantId: ctx.tenantId,
                websiteId: ctx.websiteId,
                categoryId,
                externalId: targetExtId,
                slug: targetSlug,
                name: item.name,
                description: item.description,
                price: item.price,
                currency: item.currency,
                available: item.available,
                order: item.order,
                imageAssetId,
                tagsJson,
                contentHash: hash,
              });
              created++;
            } else if (matched.contentHash === hash) {
              keptItemExtIds.add(matched.externalId);
              skipped++;
            } else {
              keptItemExtIds.add(matched.externalId);
              await tx.menuItemRecord.update({
                where: { id: matched.id },
                data: {
                  categoryId,
                  slug: targetSlug,
                  name: item.name,
                  description:
                    options.strategy === 'merge' && !item.description
                      ? matched.description
                      : item.description,
                  price: item.price,
                  currency: item.currency,
                  available: item.available,
                  order: item.order,
                  imageAssetId: imageAssetId ?? matched.imageAssetId,
                  tagsJson,
                  contentHash: hash,
                },
              });
              updated++;
            }
          }

          // Batch createMany in chunks of 500 for high performance on 5,000+ items
          for (let i = 0; i < itemsToInsert.length; i += 500) {
            const batch = itemsToInsert.slice(i, i + 500);
            await tx.menuItemRecord.createMany({ data: batch });
          }

          if (options.clearMissing) {
            const itemsToDelete = existingItems
              .filter((i) => !keptItemExtIds.has(i.externalId))
              .map((i) => i.id);
            if (itemsToDelete.length > 0) {
              await tx.menuItemRecord.deleteMany({
                where: { id: { in: itemsToDelete } },
              });
              deleted += itemsToDelete.length;
            }
            const catsToDelete = existingCats
              .filter((c) => !keptCatExtIds.has(c.externalId))
              .map((c) => c.id);
            if (catsToDelete.length > 0) {
              await tx.menuCategoryRecord.deleteMany({
                where: { id: { in: catsToDelete } },
              });
              deleted += catsToDelete.length;
            }
          }

          sectionResults.push({
            section: 'menu',
            status: 'success',
            created,
            updated,
            skipped,
            deleted,
            warnings: [],
          });
        }

        // 3E. Settings
        if (selectedSections.includes('settings') && incoming.settings) {
          const existing = await tx.siteSettingsRecord.findUnique({
            where: { websiteId: ctx.websiteId },
          });
          if (existing && options.strategy === 'skip') {
            sectionResults.push({
              section: 'settings',
              status: 'skipped',
              created: 0,
              updated: 0,
              skipped: 1,
              deleted: 0,
              warnings: [],
            });
          } else {
            const remappedSettings = structuredClone(incoming.settings);
            remappedSettings.seo.ogImageUrl = remapAssetUrl(
              remappedSettings.seo.ogImageUrl,
              assetUrlMap
            );
            const hash = sha256Hex(JSON.stringify(remappedSettings));

            await tx.siteSettingsRecord.upsert({
              where: { websiteId: ctx.websiteId },
              update: {
                businessJson: JSON.stringify(remappedSettings.business),
                seoJson: JSON.stringify(remappedSettings.seo),
                workingHoursJson: JSON.stringify(remappedSettings.workingHours),
                contentHash: hash,
              },
              create: {
                tenantId: ctx.tenantId,
                websiteId: ctx.websiteId,
                businessJson: JSON.stringify(remappedSettings.business),
                seoJson: JSON.stringify(remappedSettings.seo),
                workingHoursJson: JSON.stringify(remappedSettings.workingHours),
                contentHash: hash,
              },
            });

            sectionResults.push({
              section: 'settings',
              status: 'success',
              created: existing ? 0 : 1,
              updated: existing ? 1 : 0,
              skipped: 0,
              deleted: 0,
              warnings: [],
            });
          }
        }

        // 3F. Integrations
        if (selectedSections.includes('integrations') && incoming.integrations) {
          const existing = await tx.siteIntegrationRecord.findUnique({
            where: { websiteId: ctx.websiteId },
          });
          if (existing && options.strategy === 'skip') {
            sectionResults.push({
              section: 'integrations',
              status: 'skipped',
              created: 0,
              updated: 0,
              skipped: 1,
              deleted: 0,
              warnings: [],
            });
          } else {
            const hash = sha256Hex(JSON.stringify(incoming.integrations));
            await tx.siteIntegrationRecord.upsert({
              where: { websiteId: ctx.websiteId },
              update: {
                whatsappJson: JSON.stringify(incoming.integrations.whatsapp),
                socialLinksJson: JSON.stringify(incoming.integrations.social),
                linksJson: JSON.stringify(incoming.integrations.links),
                contentHash: hash,
              },
              create: {
                tenantId: ctx.tenantId,
                websiteId: ctx.websiteId,
                whatsappJson: JSON.stringify(incoming.integrations.whatsapp),
                socialLinksJson: JSON.stringify(incoming.integrations.social),
                linksJson: JSON.stringify(incoming.integrations.links),
                contentHash: hash,
              },
            });

            sectionResults.push({
              section: 'integrations',
              status: 'success',
              created: existing ? 0 : 1,
              updated: existing ? 1 : 0,
              skipped: 0,
              deleted: 0,
              warnings: [],
            });
          }
        }

        await tx.packageAuditLog.create({
          data: {
            tenantId: ctx.tenantId,
            websiteId: ctx.websiteId,
            actorName: ctx.actorName,
            actorRole: ctx.actorRole,
            action: 'IMPORT_APPLY',
            packageHash: session.packageHash,
            sectionsJson: JSON.stringify(selectedSections),
            result: 'SUCCESS',
            details: `${session.fileName} · strategiya=${options.strategy} · clearMissing=${String(options.clearMissing)} · backup=${backupId}`,
          },
        });
      },
      { timeout: 60000 }
    );

    const finalResult = {
      backupId,
      fileName: session.fileName,
      packageHash: session.packageHash,
      strategy: options.strategy,
      clearMissing: options.clearMissing,
      sectionResults,
      appliedAt: new Date().toISOString(),
    };

    await prisma.importJob.update({
      where: { id: jobId },
      data: {
        status: 'COMPLETED',
        progress: 100,
        currentStep: 'completed',
        backupId,
        resultJson: JSON.stringify(finalResult),
      },
    });

    emitJobProgress(jobId, {
      jobId,
      status: 'COMPLETED',
      progress: 100,
      currentStep: 'completed',
      backupId,
      result: finalResult,
    });

    return finalResult;
  } catch (err) {
    const safeError =
      err instanceof Error ? err.message : 'İdxal əməliyyatı zamanı xəta baş verdi';
    await prisma.importJob.update({
      where: { id: jobId },
      data: {
        status: 'FAILED',
        currentStep: 'failed',
        errorMessage: safeError,
      },
    });
    await prisma.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'IMPORT_APPLY',
        sectionsJson: JSON.stringify(options.sections ?? []),
        result: 'FAILED',
        details: safeError.slice(0, 300),
      },
    });
    emitJobProgress(jobId, {
      jobId,
      status: 'FAILED',
      currentStep: 'failed',
      errorMessage: safeError,
    });
    throw err;
  }
}

export async function enqueueImportApplyJob(
  ctx: TenantRequestContext,
  options: ApplyJobOptions
) {
  await ensureWebsiteInDb(ctx);
  const session = await prisma.importAnalysisSession.findFirst({
    where: {
      id: options.analysisId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!session) {
    throw new HttpApiError(404, 'ANALYSIS_NOT_FOUND', 'Analiz sessiyası tapılmadı');
  }

  const job = await prisma.importJob.create({
    data: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      analysisId: options.analysisId,
      status: 'QUEUED',
      progress: 0,
      currentStep: 'queued',
      strategy: options.strategy,
      clearMissing: options.clearMissing,
    },
  });

  // Run in background event loop tick so client can attach SSE / polling cleanly
  setImmediate(() => {
    runImportJobById(ctx, job.id, options).catch(() => {
      // error status already recorded on ImportJob + emitted
    });
  });

  return { jobId: job.id, status: job.status };
}

export async function getImportJobStatus(
  ctx: TenantRequestContext,
  jobId: string
) {
  const job = await prisma.importJob.findFirst({
    where: {
      id: jobId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!job) {
    throw new HttpApiError(404, 'JOB_NOT_FOUND', 'İdxal tapşırığı tapılmadı');
  }
  const parsedResult =
    job.status === 'COMPLETED' && job.resultJson && job.resultJson !== '{}'
      ? JSON.parse(job.resultJson)
      : null;

  return {
    jobId: job.id,
    status: job.status,
    progress: job.progress,
    currentStep: job.currentStep,
    backupId: job.backupId,
    errorMessage: job.errorMessage,
    result: parsedResult,
  };
}

export async function rollbackImportBackup(
  ctx: TenantRequestContext,
  backupId: string
) {
  const backup = await prisma.importBackup.findFirst({
    where: {
      id: backupId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!backup) {
    throw new HttpApiError(404, 'BACKUP_NOT_FOUND', 'Ehtiyat nüsxəsi tapılmadı');
  }

  const snapshot = JSON.parse(backup.snapshotJson) as {
    activeThemeVersionId: string | null;
    data: NormalizedPackageData;
  };

  await prisma.$transaction(
    async (tx) => {
      if (snapshot.activeThemeVersionId) {
        const prevTheme = await tx.themeVersion.findFirst({
          where: {
            id: snapshot.activeThemeVersionId,
            websiteId: ctx.websiteId,
          },
        });
        if (prevTheme) {
          await tx.themeVersion.updateMany({
            where: { websiteId: ctx.websiteId, status: 'PUBLISHED' },
            data: { status: 'ARCHIVED' },
          });
          await tx.themeVersion.update({
            where: { id: prevTheme.id },
            data: { status: 'PUBLISHED', publishedAt: new Date() },
          });
          await tx.website.update({
            where: { id: ctx.websiteId },
            data: { activeThemeVersionId: prevTheme.id },
          });
        }
      }

      if (snapshot.data.pages) {
        await tx.pageBlockRecord.deleteMany({
          where: { websiteId: ctx.websiteId },
        });
        for (const blk of snapshot.data.pages.blocks) {
          const propsJson = JSON.stringify(blk.props);
          await tx.pageBlockRecord.create({
            data: {
              tenantId: ctx.tenantId,
              websiteId: ctx.websiteId,
              externalId: blk.externalId,
              type: blk.type,
              order: blk.order,
              visible: blk.visible,
              propsJson,
              contentHash: sha256Hex(`${blk.type}:${blk.order}:${blk.visible}:${propsJson}`),
            },
          });
        }
      }

      if (snapshot.data.splash) {
        await tx.splashConfigRecord.upsert({
          where: { websiteId: ctx.websiteId },
          update: {
            enabled: snapshot.data.splash.enabled,
            durationMs: snapshot.data.splash.durationMs,
            backgroundColor: snapshot.data.splash.backgroundColor,
            accentColor: snapshot.data.splash.accentColor,
            headline: snapshot.data.splash.headline,
            subheadline: snapshot.data.splash.subheadline,
            animation: snapshot.data.splash.animation,
            contentHash: sha256Hex(JSON.stringify(snapshot.data.splash)),
          },
          create: {
            tenantId: ctx.tenantId,
            websiteId: ctx.websiteId,
            enabled: snapshot.data.splash.enabled,
            durationMs: snapshot.data.splash.durationMs,
            backgroundColor: snapshot.data.splash.backgroundColor,
            accentColor: snapshot.data.splash.accentColor,
            headline: snapshot.data.splash.headline,
            subheadline: snapshot.data.splash.subheadline,
            animation: snapshot.data.splash.animation,
            contentHash: sha256Hex(JSON.stringify(snapshot.data.splash)),
          },
        });
      }

      if (snapshot.data.menu) {
        await tx.menuItemRecord.deleteMany({
          where: { websiteId: ctx.websiteId },
        });
        await tx.menuCategoryRecord.deleteMany({
          where: { websiteId: ctx.websiteId },
        });
        const catIdMap = new Map<string, string>();
        for (const cat of snapshot.data.menu.categories) {
          const createdCat = await tx.menuCategoryRecord.create({
            data: {
              tenantId: ctx.tenantId,
              websiteId: ctx.websiteId,
              externalId: cat.externalId,
              slug: cat.slug,
              name: cat.name,
              description: cat.description,
              order: cat.order,
              visible: cat.visible,
              contentHash: sha256Hex(JSON.stringify(cat)),
            },
          });
          catIdMap.set(cat.externalId, createdCat.id);
        }
        for (const item of snapshot.data.menu.items) {
          const dbCatId = catIdMap.get(item.categoryExternalId);
          if (!dbCatId) continue;
          await tx.menuItemRecord.create({
            data: {
              tenantId: ctx.tenantId,
              websiteId: ctx.websiteId,
              categoryId: dbCatId,
              externalId: item.externalId,
              slug: item.slug,
              name: item.name,
              description: item.description,
              price: item.price,
              currency: item.currency,
              available: item.available,
              order: item.order,
              tagsJson: JSON.stringify(item.tags),
              contentHash: sha256Hex(JSON.stringify(item)),
            },
          });
        }
      }

      if (snapshot.data.settings) {
        await tx.siteSettingsRecord.upsert({
          where: { websiteId: ctx.websiteId },
          update: {
            businessJson: JSON.stringify(snapshot.data.settings.business),
            seoJson: JSON.stringify(snapshot.data.settings.seo),
            workingHoursJson: JSON.stringify(snapshot.data.settings.workingHours),
            contentHash: sha256Hex(JSON.stringify(snapshot.data.settings)),
          },
          create: {
            tenantId: ctx.tenantId,
            websiteId: ctx.websiteId,
            businessJson: JSON.stringify(snapshot.data.settings.business),
            seoJson: JSON.stringify(snapshot.data.settings.seo),
            workingHoursJson: JSON.stringify(snapshot.data.settings.workingHours),
            contentHash: sha256Hex(JSON.stringify(snapshot.data.settings)),
          },
        });
      }

      if (snapshot.data.integrations) {
        await tx.siteIntegrationRecord.upsert({
          where: { websiteId: ctx.websiteId },
          update: {
            whatsappJson: JSON.stringify(snapshot.data.integrations.whatsapp),
            socialLinksJson: JSON.stringify(snapshot.data.integrations.social),
            linksJson: JSON.stringify(snapshot.data.integrations.links),
            contentHash: sha256Hex(JSON.stringify(snapshot.data.integrations)),
          },
          create: {
            tenantId: ctx.tenantId,
            websiteId: ctx.websiteId,
            whatsappJson: JSON.stringify(snapshot.data.integrations.whatsapp),
            socialLinksJson: JSON.stringify(snapshot.data.integrations.social),
            linksJson: JSON.stringify(snapshot.data.integrations.links),
            contentHash: sha256Hex(JSON.stringify(snapshot.data.integrations)),
          },
        });
      }

      await tx.importBackup.update({
        where: { id: backup.id },
        data: { status: 'RESTORED', restoredAt: new Date() },
      });

      await tx.packageAuditLog.create({
        data: {
          tenantId: ctx.tenantId,
          websiteId: ctx.websiteId,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'IMPORT_ROLLBACK',
          packageHash: backup.packageHash,
          sectionsJson: backup.sectionsJson,
          result: 'SUCCESS',
          details: `Ehtiyat nüsxə (${backup.packageName}) uğurla geri qaytarıldı`,
        },
      });
    },
    { timeout: 60000 }
  );

  return { backupId: backup.id, status: 'RESTORED' };
}

export async function listThemeVersions(
  ctx: TenantRequestContext,
  websiteId: string
) {
  await ensureWebsiteInDb(ctx);
  if (websiteId !== ctx.websiteId) {
    const owned = await prisma.website.findFirst({
      where: { id: websiteId, organizationId: ctx.tenantId },
    });
    if (!owned) {
      throw new HttpApiError(403, 'FORBIDDEN', 'Bu sayt aktiv təşkilata aid deyil');
    }
  }

  const site = await prisma.website.findUnique({
    where: { id: websiteId },
  });
  const versions = await prisma.themeVersion.findMany({
    where: { tenantId: ctx.tenantId, websiteId },
    orderBy: { versionNumber: 'desc' },
  });

  return {
    activeThemeVersionId: site?.activeThemeVersionId ?? null,
    versions: versions.map((v) => ({
      id: v.id,
      versionNumber: v.versionNumber,
      name: v.name,
      status: v.status,
      source: v.source,
      createdBy: v.createdBy,
      createdAt: v.createdAt.toISOString(),
      publishedAt: v.publishedAt?.toISOString() ?? null,
      tokens: JSON.parse(v.data) as ThemeDesignTokens,
    })),
  };
}

export async function rollbackThemeVersion(
  ctx: TenantRequestContext,
  websiteId: string,
  targetVersionId: string
) {
  await ensureWebsiteInDb(ctx);
  const target = await prisma.themeVersion.findFirst({
    where: {
      id: targetVersionId,
      tenantId: ctx.tenantId,
      websiteId,
    },
  });
  if (!target) {
    throw new HttpApiError(404, 'THEME_VERSION_NOT_FOUND', 'Tema versiyası tapılmadı');
  }

  const activated = await prisma.$transaction(async (tx) => {
    const agg = await tx.themeVersion.aggregate({
      where: { websiteId },
      _max: { versionNumber: true },
    });
    const nextVer = (agg._max.versionNumber ?? 0) + 1;

    await tx.themeVersion.updateMany({
      where: { websiteId, status: 'PUBLISHED' },
      data: { status: 'ARCHIVED' },
    });

    const created = await tx.themeVersion.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId,
        versionNumber: nextVer,
        name: `${target.name} (Rollback v${target.versionNumber})`,
        data: target.data,
        status: 'PUBLISHED',
        source: target.source,
        createdBy: ctx.actorName,
        publishedAt: new Date(),
      },
    });

    await tx.website.update({
      where: { id: websiteId },
      data: { activeThemeVersionId: created.id },
    });

    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'THEME_ROLLBACK',
        sectionsJson: JSON.stringify(['theme']),
        result: 'SUCCESS',
        details: `v${target.versionNumber} → yeni v${nextVer} aktivləşdirildi`,
      },
    });

    return created;
  });

  return {
    id: activated.id,
    versionNumber: activated.versionNumber,
    name: activated.name,
    status: activated.status,
  };
}
