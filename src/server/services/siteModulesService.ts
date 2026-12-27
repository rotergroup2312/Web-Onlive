import fs from 'node:fs/promises';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { ensureWebsiteInDb, MODULE_ASSETS_STORAGE_ROOT } from '../db/bootstrap';
import { HttpApiError, type TenantRequestContext } from '../security/middleware';
import { inspectAndExtractModuleZip } from '../security/moduleZipGuard';
import { sha256Hex } from '../security/signing';
import { hasPermission } from '../../lib/rbac/permissions';
import type { Role } from '../../lib/rbac/types';
import {
  buildModuleSandboxSrcDoc,
  MODULE_CODE_LIMITS,
} from '../../modules/site-modules/services/moduleSandbox';
import type {
  ModuleInputMode,
  ModuleZipFileMeta,
  ModuleZipUploadResult,
  SiteModuleItem,
  SiteModuleStatus,
  SiteModuleVersionItem,
  TsCompileDiagnostic,
  TsCompileResult,
} from '../../modules/site-modules/types';

const MAX_RETAINED_VERSIONS = 20;

export const MODULE_ZIP_FILE_META_SCHEMA = z.object({
  path: z.string().min(1).max(260),
  ext: z.string().min(1).max(20),
  mimeType: z.string().min(1).max(120),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().min(1).max(128),
});

export const SITE_MODULE_PAYLOAD_SCHEMA = z.object({
  title: z.string().trim().min(2, 'Ad sahəsi ən azı 2 simvol olmalıdır').max(160),
  subtitle: z.string().trim().max(400).optional().default(''),
  category: z.string().trim().min(1).max(80).default('Görünüş'),
  status: z.enum(['active', 'pending', 'completed', 'draft']).default('active'),
  notes: z.string().trim().max(4000).optional().default(''),
  inputMode: z.enum(['editor', 'zip']).optional().default('editor'),
  htmlCode: z.string().nullable().optional().default(null),
  cssCode: z.string().nullable().optional().default(null),
  jsCode: z.string().nullable().optional().default(null),
  tsCode: z.string().nullable().optional().default(null),
  compiledJs: z.string().nullable().optional().default(null),
  entryPath: z.string().max(260).nullable().optional().default(null),
  zipFiles: z.array(MODULE_ZIP_FILE_META_SCHEMA).optional().default([]),
  commitNote: z.string().trim().max(240).optional().default(''),
});

export type SiteModuleMutationInput = z.infer<typeof SITE_MODULE_PAYLOAD_SCHEMA>;

const BASELINE_MODULES = [
  {
    externalId: 'sm-1',
    title: 'Açılış Splash Ekranı (0.8 san)',
    subtitle: 'Brend loqosu və yumşaq keçid animasiyası',
    category: 'Görünüş',
    status: 'active' as const,
    updatedAt: new Date('2025-05-23T11:00:00Z'),
  },
  {
    externalId: 'sm-2',
    title: 'Onlayn Səbət və Kassa',
    subtitle: 'Kapital / Pasha Bank ödəniş şlüzü',
    category: 'Satış',
    status: 'active' as const,
    updatedAt: new Date('2025-05-22T15:00:00Z'),
  },
];

export function assertModulePermission(
  ctx: TenantRequestContext,
  action: 'view' | 'create' | 'edit' | 'delete' | 'upload'
): void {
  const role = ctx.actorRole as Role;
  if (action === 'view') {
    if (!hasPermission(role, 'site:view')) {
      throw new HttpApiError(403, 'FORBIDDEN', 'Sayt modullarına baxış icazəniz yoxdur.');
    }
    return;
  }

  if (action === 'create') {
    if (role !== 'SuperAdmin' && !hasPermission(role, 'site:create')) {
      throw new HttpApiError(
        403,
        'FORBIDDEN',
        'Yalnız SuperAdmin və modul yaratma icazəsi olan rollar kod yaza və ya yükləyə bilər.'
      );
    }
    return;
  }

  if (action === 'upload') {
    if (
      role !== 'SuperAdmin' &&
      !hasPermission(role, 'site:create') &&
      !hasPermission(role, 'site:edit')
    ) {
      throw new HttpApiError(
        403,
        'FORBIDDEN',
        'Yalnız SuperAdmin və icazəsi olan rollar ZIP modul paketi yükləyə bilər.'
      );
    }
    return;
  }

  if (action === 'delete') {
    if (role !== 'SuperAdmin' && !hasPermission(role, 'site:delete')) {
      throw new HttpApiError(403, 'FORBIDDEN', 'Modulu silmək üçün icazəniz yoxdur.');
    }
    return;
  }

  if (role !== 'SuperAdmin' && !hasPermission(role, 'site:edit')) {
    throw new HttpApiError(
      403,
      'FORBIDDEN',
      'Yalnız SuperAdmin və redaktə icazəsi olan rollar modul kodunu dəyişə bilər.'
    );
  }
}

function parseZipFilesJson(raw: string | null): ModuleZipFileMeta[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mapModuleRecord(row: {
  id: string;
  externalId: string;
  tenantId: string;
  websiteId: string;
  title: string;
  subtitle: string;
  category: string;
  status: string;
  notes: string;
  inputMode: string;
  htmlCode: string | null;
  cssCode: string | null;
  jsCode: string | null;
  tsCode: string | null;
  compiledJs: string | null;
  entryPath: string | null;
  zipFilesJson: string | null;
  currentVersion: number;
  updatedAt: Date;
  createdAt: Date;
}): SiteModuleItem {
  return {
    id: row.id,
    externalId: row.externalId,
    organizationId: row.tenantId,
    websiteId: row.websiteId,
    title: row.title,
    subtitle: row.subtitle,
    category: row.category,
    status: row.status as SiteModuleStatus,
    notes: row.notes,
    inputMode: row.inputMode === 'zip' ? 'zip' : 'editor',
    htmlCode: row.htmlCode,
    cssCode: row.cssCode,
    jsCode: row.jsCode,
    tsCode: row.tsCode,
    compiledJs: row.compiledJs,
    entryPath: row.entryPath,
    zipFiles: parseZipFilesJson(row.zipFilesJson),
    currentVersion: row.currentVersion,
    updatedAt: row.updatedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function mapVersionRecord(row: {
  id: string;
  moduleId: string;
  versionNumber: number;
  inputMode: string;
  htmlCode: string | null;
  cssCode: string | null;
  jsCode: string | null;
  tsCode: string | null;
  compiledJs: string | null;
  entryPath: string | null;
  zipFilesJson: string | null;
  commitNote: string;
  createdBy: string;
  createdAt: Date;
}): SiteModuleVersionItem {
  return {
    id: row.id,
    moduleId: row.moduleId,
    versionNumber: row.versionNumber,
    inputMode: row.inputMode === 'zip' ? 'zip' : 'editor',
    htmlCode: row.htmlCode,
    cssCode: row.cssCode,
    jsCode: row.jsCode,
    tsCode: row.tsCode,
    compiledJs: row.compiledJs,
    entryPath: row.entryPath,
    zipFiles: parseZipFilesJson(row.zipFilesJson),
    commitNote: row.commitNote,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function compileTypeScriptCode(
  tsCode: string,
  sourcefile = 'module.ts'
): Promise<TsCompileResult> {
  if (!tsCode.trim()) {
    return { ok: true, compiledJs: '', errors: [] };
  }
  if (Buffer.byteLength(tsCode, 'utf8') > MODULE_CODE_LIMITS.TS_BYTES) {
    return {
      ok: false,
      compiledJs: '',
      errors: [
        {
          line: 1,
          column: 1,
          text: `TypeScript kodu maksimum ${Math.round(
            MODULE_CODE_LIMITS.TS_BYTES / 1024
          )}KB limitini aşır.`,
        },
      ],
    };
  }

  try {
    const res = await esbuild.transform(tsCode, {
      loader: 'ts',
      target: 'es2020',
      format: 'iife',
      sourcefile,
      minify: false,
    });
    return {
      ok: true,
      compiledJs: res.code,
      errors: [],
    };
  } catch (err) {
    const failure = err as {
      errors?: Array<{
        text?: string;
        location?: { line?: number; column?: number } | null;
      }>;
      message?: string;
    };
    const diags: TsCompileDiagnostic[] =
      Array.isArray(failure?.errors) && failure.errors.length > 0
        ? failure.errors.map((e) => ({
            line: e.location?.line ?? 1,
            column: (e.location?.column ?? 0) + 1,
            text: e.text || 'TypeScript kompilyasiya xətası',
          }))
        : [
            {
              line: 1,
              column: 1,
              text: failure?.message || 'TypeScript kompilyasiya xətası',
            },
          ];
    return {
      ok: false,
      compiledJs: '',
      errors: diags,
    };
  }
}

function assertCodeSizeLimits(input: {
  inputMode: ModuleInputMode;
  htmlCode?: string | null;
  cssCode?: string | null;
  jsCode?: string | null;
  tsCode?: string | null;
}): void {
  const htmlMax =
    input.inputMode === 'zip'
      ? MODULE_CODE_LIMITS.ZIP_BUNDLE_BYTES
      : MODULE_CODE_LIMITS.HTML_BYTES;
  const cssMax =
    input.inputMode === 'zip'
      ? MODULE_CODE_LIMITS.ZIP_BUNDLE_BYTES
      : MODULE_CODE_LIMITS.CSS_BYTES;

  if (input.htmlCode && Buffer.byteLength(input.htmlCode, 'utf8') > htmlMax) {
    throw new HttpApiError(
      400,
      'HTML_SIZE_LIMIT_EXCEEDED',
      `HTML kodu icazə verilən ölçü limitini (${Math.round(htmlMax / 1024)}KB) aşır.`
    );
  }
  if (input.cssCode && Buffer.byteLength(input.cssCode, 'utf8') > cssMax) {
    throw new HttpApiError(
      400,
      'CSS_SIZE_LIMIT_EXCEEDED',
      `CSS kodu icazə verilən ölçü limitini (${Math.round(cssMax / 1024)}KB) aşır.`
    );
  }
  if (
    input.jsCode &&
    Buffer.byteLength(input.jsCode, 'utf8') > MODULE_CODE_LIMITS.JS_BYTES
  ) {
    throw new HttpApiError(
      400,
      'JS_SIZE_LIMIT_EXCEEDED',
      `JavaScript kodu icazə verilən 100KB limitini aşır.`
    );
  }
  if (
    input.tsCode &&
    Buffer.byteLength(input.tsCode, 'utf8') > MODULE_CODE_LIMITS.TS_BYTES
  ) {
    throw new HttpApiError(
      400,
      'TS_SIZE_LIMIT_EXCEEDED',
      `TypeScript kodu icazə verilən 100KB limitini aşır.`
    );
  }
}

function normalizeNullableCode(val: string | null | undefined): string | null {
  if (typeof val !== 'string') return null;
  return val.length > 0 ? val : null;
}

function resolveZipRefPath(baseDir: string, rawRef: string): string | null {
  const cleaned = rawRef.split('#')[0].split('?')[0].trim();
  if (
    !cleaned ||
    cleaned.startsWith('http://') ||
    cleaned.startsWith('https://') ||
    cleaned.startsWith('data:') ||
    cleaned.startsWith('blob:') ||
    cleaned.startsWith('//')
  ) {
    return null;
  }
  const joined = baseDir ? `${baseDir}/${cleaned}` : cleaned;
  const normalized = path.posix.normalize(joined.replace(/^\/+/, ''));
  if (normalized.startsWith('..')) return null;
  return normalized;
}

export async function processUploadedModuleZip(
  ctx: TenantRequestContext,
  zipBuffer: Buffer
): Promise<ModuleZipUploadResult> {
  await ensureWebsiteInDb(ctx);
  assertModulePermission(ctx, 'upload');

  const extracted = await inspectAndExtractModuleZip(zipBuffer);
  const warnings: string[] = [];

  // Persist extracted verified files under tenant-scoped directory safely
  const batchFolder = `zip-${Date.now()}-${sha256Hex(zipBuffer).slice(0, 8)}`;
  const tenantBase = path.resolve(MODULE_ASSETS_STORAGE_ROOT, ctx.tenantId);
  const batchDir = path.resolve(tenantBase, batchFolder);
  if (!batchDir.startsWith(tenantBase + path.sep)) {
    throw new HttpApiError(400, 'INVALID_PATH', 'Yanlış saxlama qovluğu.');
  }
  await fs.mkdir(batchDir, { recursive: true });

  const fileMetaList: ModuleZipFileMeta[] = [];
  const dataUriMap = new Map<string, string>();
  const compiledTsMap = new Map<string, string>();
  const rawTsSources: string[] = [];

  for (const [zipPath, file] of extracted.files.entries()) {
    const targetPath = path.resolve(batchDir, zipPath);
    if (!targetPath.startsWith(batchDir + path.sep)) {
      throw new HttpApiError(400, 'ZIP_SLIP_DETECTED', `Təhlükəli fayl yolu: ${zipPath}`);
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, file.buffer);

    fileMetaList.push({
      path: file.zipPath,
      ext: file.ext,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      sha256: file.sha256,
    });

    if (
      file.ext === '.png' ||
      file.ext === '.jpg' ||
      file.ext === '.webp' ||
      file.ext === '.svg' ||
      file.ext === '.woff2'
    ) {
      dataUriMap.set(
        zipPath,
        `data:${file.mimeType};base64,${file.buffer.toString('base64')}`
      );
    }

    if (file.ext === '.ts') {
      const tsText = file.buffer.toString('utf8');
      rawTsSources.push(`// --- ${zipPath} ---\n${tsText}`);
      const compiled = await compileTypeScriptCode(tsText, zipPath);
      if (!compiled.ok) {
        const firstErr = compiled.errors[0];
        throw new HttpApiError(
          422,
          'TS_COMPILE_ERROR',
          `ZIP daxilindəki "${zipPath}" faylında TypeScript xətası (sətir ${firstErr.line}:${firstErr.column}): ${firstErr.text}`
        );
      }
      compiledTsMap.set(zipPath, compiled.compiledJs);
    }
  }

  let htmlContent = extracted.files.get('index.html')!.buffer.toString('utf8');
  const collectedCss: string[] = [];
  const collectedJs: string[] = [];
  const collectedCompiledTs: string[] = [];
  const inlinedFiles = new Set<string>(['index.html']);

  // Inline local <link rel="stylesheet" href="..."> regardless of attribute order
  htmlContent = htmlContent.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/\brel\s*=\s*(?:["'][^"']*\bstylesheet\b[^"']*["']|stylesheet\b)/i.test(tag)) {
      return tag;
    }
    const hrefMatch = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!hrefMatch) return tag;
    const refPath = resolveZipRefPath('', hrefMatch[1]);
    const cssFile = refPath ? extracted.files.get(refPath) : undefined;
    if (!cssFile || cssFile.ext !== '.css') {
      return tag;
    }
    inlinedFiles.add(refPath!);
    let cssText = cssFile.buffer.toString('utf8');
    const cssDir = path.posix.dirname(refPath!) === '.' ? '' : path.posix.dirname(refPath!);
    cssText = cssText.replace(/url\((['"]?)([^'")]+)\1\)/gi, (uMatch, _q, assetHref) => {
      const resolvedAsset = resolveZipRefPath(cssDir, assetHref);
      const dataUri = resolvedAsset ? dataUriMap.get(resolvedAsset) : undefined;
      return dataUri ? `url("${dataUri}")` : uMatch;
    });
    collectedCss.push(`/* ${refPath} */\n${cssText}`);
    return '';
  });

  // Inline local <script src="..."></script> (both .js and .ts)
  htmlContent = htmlContent.replace(
    /<script\b[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi,
    (match, src) => {
      const refPath = resolveZipRefPath('', src);
      if (!refPath) return match;
      const scriptFile = extracted.files.get(refPath);
      if (!scriptFile) return match;
      if (scriptFile.ext === '.js') {
        inlinedFiles.add(refPath);
        collectedJs.push(`// ${refPath}\n${scriptFile.buffer.toString('utf8')}`);
        return '';
      }
      if (scriptFile.ext === '.ts') {
        inlinedFiles.add(refPath);
        const compiled = compiledTsMap.get(refPath) ?? '';
        collectedCompiledTs.push(`// ${refPath} (TS->JS)\n${compiled}`);
        return '';
      }
      return match;
    }
  );

  // Extract inline <style> blocks into CSS tab before unwrapping <body>
  htmlContent = htmlContent.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_m, cssBody) => {
    if (String(cssBody).trim()) {
      collectedCss.push(String(cssBody).trim());
    }
    return '';
  });

  // Extract inline <script> blocks without src into JS tab
  htmlContent = htmlContent.replace(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi, (_m, jsBody) => {
    if (String(jsBody).trim()) {
      collectedJs.push(String(jsBody).trim());
    }
    return '';
  });

  // If full HTML document was provided, unwrap <body>...</body> cleanly for the sandbox container
  const bodyMatch = htmlContent.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) {
    htmlContent = bodyMatch[1].trim();
  }

  // Rewrite relative asset attributes src="..." / poster="..." for images & svg
  htmlContent = htmlContent.replace(
    /\b(src|poster)=["']([^"']+)["']/gi,
    (match, attr, ref) => {
      const refPath = resolveZipRefPath('', ref);
      const dataUri = refPath ? dataUriMap.get(refPath) : undefined;
      return dataUri ? `${attr}="${dataUri}"` : match;
    }
  );

  // Include any unlinked .css / .js / .ts files cleanly so single-index ZIPs still execute helper scripts/styles
  for (const [zipPath, file] of extracted.files.entries()) {
    if (inlinedFiles.has(zipPath)) continue;
    if (file.ext === '.css') {
      let cssText = file.buffer.toString('utf8');
      const cssDir = path.posix.dirname(zipPath) === '.' ? '' : path.posix.dirname(zipPath);
      cssText = cssText.replace(/url\((['"]?)([^'")]+)\1\)/gi, (uMatch, _q, assetHref) => {
        const resolvedAsset = resolveZipRefPath(cssDir, assetHref);
        const dataUri = resolvedAsset ? dataUriMap.get(resolvedAsset) : undefined;
        return dataUri ? `url("${dataUri}")` : uMatch;
      });
      collectedCss.push(`/* ${zipPath} */\n${cssText}`);
    } else if (file.ext === '.js') {
      collectedJs.push(`// ${zipPath}\n${file.buffer.toString('utf8')}`);
    } else if (file.ext === '.ts') {
      collectedCompiledTs.push(`// ${zipPath} (TS->JS)\n${compiledTsMap.get(zipPath) ?? ''}`);
    }
  }

  const result: ModuleZipUploadResult = {
    entryPath: extracted.entryPath,
    htmlCode: htmlContent,
    cssCode: collectedCss.join('\n\n'),
    jsCode: collectedJs.join('\n\n'),
    tsCode: rawTsSources.join('\n\n'),
    compiledJs: collectedCompiledTs.join('\n\n'),
    files: fileMetaList,
    warnings,
    totalBytes: extracted.totalUncompressedBytes,
  };

  assertCodeSizeLimits({
    inputMode: 'zip',
    htmlCode: result.htmlCode,
    cssCode: result.cssCode,
    jsCode: result.jsCode,
    tsCode: result.tsCode,
  });

  return result;
}

export async function ensureBaselineModulesForWebsite(
  ctx: TenantRequestContext
): Promise<void> {
  await ensureWebsiteInDb(ctx);

  const count = await prisma.siteModuleRecord.count({
    where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
  });
  if (count > 0) return;

  const alreadySeeded = await prisma.packageAuditLog.findFirst({
    where: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      action: 'SITE_MODULES_SEEDED',
    },
    select: { id: true },
  });
  if (alreadySeeded) return;

  await prisma.$transaction(async (tx) => {
    for (const base of BASELINE_MODULES) {
      const mod = await tx.siteModuleRecord.create({
        data: {
          tenantId: ctx.tenantId,
          websiteId: ctx.websiteId,
          externalId: base.externalId,
          title: base.title,
          subtitle: base.subtitle,
          category: base.category,
          status: base.status,
          notes: '',
          inputMode: 'editor',
          htmlCode: null,
          cssCode: null,
          jsCode: null,
          tsCode: null,
          compiledJs: null,
          entryPath: null,
          zipFilesJson: null,
          currentVersion: 1,
          updatedAt: base.updatedAt,
        },
      });

      await tx.siteModuleVersion.create({
        data: {
          moduleId: mod.id,
          tenantId: ctx.tenantId,
          websiteId: ctx.websiteId,
          versionNumber: 1,
          inputMode: 'editor',
          htmlCode: null,
          cssCode: null,
          jsCode: null,
          tsCode: null,
          compiledJs: null,
          entryPath: null,
          zipFilesJson: null,
          commitNote: 'İlkin modul qeydi',
          createdBy: 'Sistem',
        },
      });
    }

    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'SITE_MODULES_SEEDED',
        sectionsJson: JSON.stringify(['site-modules']),
        result: 'SUCCESS',
        details: 'Standart sayt modulları bazası yaradıldı.',
      },
    });
  });
}

export async function listSiteModules(
  ctx: TenantRequestContext
): Promise<SiteModuleItem[]> {
  assertModulePermission(ctx, 'view');
  await ensureBaselineModulesForWebsite(ctx);

  const rows = await prisma.siteModuleRecord.findMany({
    where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
    orderBy: { updatedAt: 'desc' },
  });

  return rows.map(mapModuleRecord);
}

export async function getSiteModuleById(
  ctx: TenantRequestContext,
  moduleId: string
): Promise<SiteModuleItem> {
  assertModulePermission(ctx, 'view');
  await ensureBaselineModulesForWebsite(ctx);

  const row = await prisma.siteModuleRecord.findFirst({
    where: {
      id: moduleId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!row) {
    throw new HttpApiError(404, 'MODULE_NOT_FOUND', 'Modul tapılmadı.');
  }
  return mapModuleRecord(row);
}

async function resolveAndValidateCodePayload(
  input: SiteModuleMutationInput
): Promise<{
  inputMode: ModuleInputMode;
  htmlCode: string | null;
  cssCode: string | null;
  jsCode: string | null;
  tsCode: string | null;
  compiledJs: string | null;
  entryPath: string | null;
  zipFilesJson: string | null;
}> {
  const inputMode: ModuleInputMode = input.inputMode === 'zip' ? 'zip' : 'editor';
  const htmlCode = normalizeNullableCode(input.htmlCode);
  const cssCode = normalizeNullableCode(input.cssCode);
  const jsCode = normalizeNullableCode(input.jsCode);
  const tsCode = normalizeNullableCode(input.tsCode);
  let compiledJs = normalizeNullableCode(input.compiledJs);

  assertCodeSizeLimits({ inputMode, htmlCode, cssCode, jsCode, tsCode });

  if (tsCode && tsCode.trim()) {
    const compiled = await compileTypeScriptCode(tsCode, 'module.ts');
    if (!compiled.ok) {
      const first = compiled.errors[0];
      throw new HttpApiError(
        422,
        'TS_COMPILE_ERROR',
        `TypeScript kompilyasiya xətası (sətir ${first.line}:${first.column}): ${first.text}`
      );
    }
    compiledJs = compiled.compiledJs;
  } else if (inputMode === 'editor') {
    compiledJs = null;
  }

  return {
    inputMode,
    htmlCode,
    cssCode,
    jsCode,
    tsCode,
    compiledJs,
    entryPath: inputMode === 'zip' ? input.entryPath || 'index.html' : null,
    zipFilesJson:
      input.zipFiles && input.zipFiles.length > 0
        ? JSON.stringify(input.zipFiles)
        : null,
  };
}

async function pruneOldModuleVersions(moduleId: string): Promise<void> {
  const versions = await prisma.siteModuleVersion.findMany({
    where: { moduleId },
    orderBy: { versionNumber: 'desc' },
    select: { id: true },
  });
  if (versions.length <= MAX_RETAINED_VERSIONS) return;
  const toDelete = versions.slice(MAX_RETAINED_VERSIONS).map((v) => v.id);
  await prisma.siteModuleVersion.deleteMany({
    where: { id: { in: toDelete } },
  });
}

export async function createSiteModule(
  ctx: TenantRequestContext,
  rawInput: unknown
): Promise<SiteModuleItem> {
  await ensureBaselineModulesForWebsite(ctx);
  const input = SITE_MODULE_PAYLOAD_SCHEMA.parse(rawInput);

  const hasCode = Boolean(
    input.htmlCode?.trim() ||
      input.cssCode?.trim() ||
      input.jsCode?.trim() ||
      input.tsCode?.trim() ||
      input.zipFiles.length > 0
  );
  assertModulePermission(ctx, 'create');

  const resolvedCode = await resolveAndValidateCodePayload(input);
  const externalId = `sm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const created = await prisma.$transaction(async (tx) => {
    const mod = await tx.siteModuleRecord.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        externalId,
        title: input.title,
        subtitle: input.subtitle || input.category,
        category: input.category,
        status: input.status,
        notes: input.notes || '',
        inputMode: resolvedCode.inputMode,
        htmlCode: resolvedCode.htmlCode,
        cssCode: resolvedCode.cssCode,
        jsCode: resolvedCode.jsCode,
        tsCode: resolvedCode.tsCode,
        compiledJs: resolvedCode.compiledJs,
        entryPath: resolvedCode.entryPath,
        zipFilesJson: resolvedCode.zipFilesJson,
        currentVersion: 1,
      },
    });

    await tx.siteModuleVersion.create({
      data: {
        moduleId: mod.id,
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        versionNumber: 1,
        inputMode: resolvedCode.inputMode,
        htmlCode: resolvedCode.htmlCode,
        cssCode: resolvedCode.cssCode,
        jsCode: resolvedCode.jsCode,
        tsCode: resolvedCode.tsCode,
        compiledJs: resolvedCode.compiledJs,
        entryPath: resolvedCode.entryPath,
        zipFilesJson: resolvedCode.zipFilesJson,
        commitNote:
          input.commitNote ||
          (hasCode ? 'İlkin kod versiyası' : 'Standart modul yaradıldı'),
        createdBy: ctx.actorName,
      },
    });

    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'SITE_MODULE_CREATE',
        sectionsJson: JSON.stringify(['site-modules']),
        result: 'SUCCESS',
        details: `"${input.title}" modulu yaradıldı (${resolvedCode.inputMode}).`,
      },
    });

    return mod;
  });

  return mapModuleRecord(created);
}

export async function updateSiteModule(
  ctx: TenantRequestContext,
  moduleId: string,
  rawInput: unknown
): Promise<SiteModuleItem> {
  await ensureBaselineModulesForWebsite(ctx);
  const input = SITE_MODULE_PAYLOAD_SCHEMA.parse(rawInput);

  const existing = await prisma.siteModuleRecord.findFirst({
    where: {
      id: moduleId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!existing) {
    throw new HttpApiError(404, 'MODULE_NOT_FOUND', 'Redaktə ediləcək modul tapılmadı.');
  }

  assertModulePermission(ctx, 'edit');

  const resolvedCode = await resolveAndValidateCodePayload(input);
  const nextVersion = existing.currentVersion + 1;

  const updated = await prisma.$transaction(async (tx) => {
    const mod = await tx.siteModuleRecord.update({
      where: { id: existing.id },
      data: {
        title: input.title,
        subtitle: input.subtitle || 'Məlumat yeniləndi',
        category: input.category,
        status: input.status,
        notes: input.notes || '',
        inputMode: resolvedCode.inputMode,
        htmlCode: resolvedCode.htmlCode,
        cssCode: resolvedCode.cssCode,
        jsCode: resolvedCode.jsCode,
        tsCode: resolvedCode.tsCode,
        compiledJs: resolvedCode.compiledJs,
        entryPath: resolvedCode.entryPath,
        zipFilesJson: resolvedCode.zipFilesJson,
        currentVersion: nextVersion,
      },
    });

    await tx.siteModuleVersion.create({
      data: {
        moduleId: existing.id,
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        versionNumber: nextVersion,
        inputMode: resolvedCode.inputMode,
        htmlCode: resolvedCode.htmlCode,
        cssCode: resolvedCode.cssCode,
        jsCode: resolvedCode.jsCode,
        tsCode: resolvedCode.tsCode,
        compiledJs: resolvedCode.compiledJs,
        entryPath: resolvedCode.entryPath,
        zipFilesJson: resolvedCode.zipFilesJson,
        commitNote: input.commitNote || `Versiya v${nextVersion} saxlanıldı`,
        createdBy: ctx.actorName,
      },
    });

    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'SITE_MODULE_UPDATE',
        sectionsJson: JSON.stringify(['site-modules']),
        result: 'SUCCESS',
        details: `"${input.title}" modulu v${nextVersion} olaraq yeniləndi.`,
      },
    });

    return mod;
  });

  await pruneOldModuleVersions(existing.id);

  return mapModuleRecord(updated);
}

export async function listSiteModuleVersions(
  ctx: TenantRequestContext,
  moduleId: string
): Promise<SiteModuleVersionItem[]> {
  assertModulePermission(ctx, 'view');
  const existing = await prisma.siteModuleRecord.findFirst({
    where: {
      id: moduleId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
    select: { id: true },
  });
  if (!existing) {
    throw new HttpApiError(404, 'MODULE_NOT_FOUND', 'Modul tapılmadı.');
  }

  const versions = await prisma.siteModuleVersion.findMany({
    where: {
      moduleId: existing.id,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
    orderBy: { versionNumber: 'desc' },
    take: MAX_RETAINED_VERSIONS,
  });

  return versions.map(mapVersionRecord);
}

export async function rollbackSiteModuleVersion(
  ctx: TenantRequestContext,
  moduleId: string,
  versionId: string
): Promise<{ module: SiteModuleItem; versions: SiteModuleVersionItem[] }> {
  assertModulePermission(ctx, 'edit');

  const existing = await prisma.siteModuleRecord.findFirst({
    where: {
      id: moduleId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!existing) {
    throw new HttpApiError(404, 'MODULE_NOT_FOUND', 'Modul tapılmadı.');
  }

  const targetVersion = await prisma.siteModuleVersion.findFirst({
    where: {
      id: versionId,
      moduleId: existing.id,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!targetVersion) {
    throw new HttpApiError(404, 'VERSION_NOT_FOUND', 'Seçilmiş modul versiyası tapılmadı.');
  }

  const nextVersion = existing.currentVersion + 1;

  const updated = await prisma.$transaction(async (tx) => {
    const mod = await tx.siteModuleRecord.update({
      where: { id: existing.id },
      data: {
        inputMode: targetVersion.inputMode,
        htmlCode: targetVersion.htmlCode,
        cssCode: targetVersion.cssCode,
        jsCode: targetVersion.jsCode,
        tsCode: targetVersion.tsCode,
        compiledJs: targetVersion.compiledJs,
        entryPath: targetVersion.entryPath,
        zipFilesJson: targetVersion.zipFilesJson,
        currentVersion: nextVersion,
      },
    });

    await tx.siteModuleVersion.create({
      data: {
        moduleId: existing.id,
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        versionNumber: nextVersion,
        inputMode: targetVersion.inputMode,
        htmlCode: targetVersion.htmlCode,
        cssCode: targetVersion.cssCode,
        jsCode: targetVersion.jsCode,
        tsCode: targetVersion.tsCode,
        compiledJs: targetVersion.compiledJs,
        entryPath: targetVersion.entryPath,
        zipFilesJson: targetVersion.zipFilesJson,
        commitNote: `v${targetVersion.versionNumber} versiyasına geri qaytarıldı`,
        createdBy: ctx.actorName,
      },
    });

    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'SITE_MODULE_ROLLBACK',
        sectionsJson: JSON.stringify(['site-modules']),
        result: 'SUCCESS',
        details: `"${existing.title}" modulu v${targetVersion.versionNumber} versiyasına geri qaytarıldı.`,
      },
    });

    return mod;
  });

  await pruneOldModuleVersions(existing.id);
  const versions = await listSiteModuleVersions(ctx, existing.id);

  return {
    module: mapModuleRecord(updated),
    versions,
  };
}

export async function deleteSiteModule(
  ctx: TenantRequestContext,
  moduleId: string
): Promise<void> {
  assertModulePermission(ctx, 'delete');

  const existing = await prisma.siteModuleRecord.findFirst({
    where: {
      id: moduleId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!existing) {
    throw new HttpApiError(404, 'MODULE_NOT_FOUND', 'Silinəcək modul tapılmadı.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.siteModuleRecord.delete({ where: { id: existing.id } });
    await tx.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'SITE_MODULE_DELETE',
        sectionsJson: JSON.stringify(['site-modules']),
        result: 'SUCCESS',
        details: `"${existing.title}" modulu silindi.`,
      },
    });
  });
}

export async function buildSiteModulePreviewHtml(
  ctx: TenantRequestContext,
  moduleId: string,
  theme: 'dark' | 'light' = 'dark'
): Promise<string> {
  const mod = await getSiteModuleById(ctx, moduleId);
  return buildModuleSandboxSrcDoc(
    {
      moduleId: mod.id,
      title: mod.title,
      subtitle: mod.subtitle,
      inputMode: mod.inputMode,
      htmlCode: mod.htmlCode,
      cssCode: mod.cssCode,
      jsCode: mod.jsCode,
      tsCode: mod.tsCode,
      compiledJs: mod.compiledJs,
    },
    theme
  );
}
