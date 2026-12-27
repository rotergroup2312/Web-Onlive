import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../db/prisma';
import { BACKUPS_STORAGE_ROOT, ensureWebsiteInDb } from '../db/bootstrap';
import { HttpApiError, type TenantRequestContext } from '../security/middleware';
import { sha256Hex } from '../security/signing';
import {
  ALL_PACKAGE_SECTIONS,
  type PackageScope,
  type PackageSection,
} from '../../lib/package-schema/types';
import { buildExportZipBuffer, resolveExportSections } from './exportService';
import {
  analyzeUploadedPackage,
  runImportJobById,
} from './importService';
import {
  computeNextWeeklyRunAt,
  isScheduleDue,
  selectPrunableBackupIds,
} from './backupScheduleMath';

export interface ScheduledBackupDto {
  id: string;
  fileName: string;
  sizeBytes: number;
  packageHash: string;
  scope: PackageScope;
  sections: PackageSection[];
  signed: boolean;
  trigger: 'SCHEDULED' | 'MANUAL';
  status: string;
  createdBy: string;
  createdAt: string;
  restoredAt: string | null;
}

const activeWebsiteBackupLocks = new Set<string>();
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let schedulerTickRunning = false;

function assertValidTenantId(tenantId: string): string {
  if (!/^[a-zA-Z0-9._-]+$/.test(tenantId)) {
    throw new HttpApiError(400, 'INVALID_TENANT_ID', 'Etibarsız təşkilat identifikatoru');
  }
  return tenantId;
}

function resolveTenantBackupPath(tenantId: string, fileName: string): {
  relPath: string;
  absPath: string;
  tenantDir: string;
} {
  const cleanTenant = assertValidTenantId(tenantId);
  const safeBase = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safeBase || safeBase === '.' || safeBase === '..') {
    throw new HttpApiError(400, 'INVALID_BACKUP_FILENAME', 'Etibarsız ehtiyat fayl adı');
  }
  const tenantDir = path.resolve(BACKUPS_STORAGE_ROOT, cleanTenant);
  const absPath = path.resolve(tenantDir, safeBase);
  if (!absPath.startsWith(tenantDir + path.sep)) {
    throw new HttpApiError(403, 'BACKUP_PATH_FORBIDDEN', 'Fayl yoluna icazə yoxdur');
  }
  return {
    relPath: path.join(cleanTenant, safeBase),
    absPath,
    tenantDir,
  };
}

function resolveExistingBackupPath(tenantId: string, storagePath: string): string {
  const cleanTenant = assertValidTenantId(tenantId);
  const tenantDir = path.resolve(BACKUPS_STORAGE_ROOT, cleanTenant);
  const absPath = path.resolve(BACKUPS_STORAGE_ROOT, storagePath);
  if (!absPath.startsWith(tenantDir + path.sep)) {
    throw new HttpApiError(403, 'BACKUP_PATH_FORBIDDEN', 'Fayl yoluna icazə yoxdur');
  }
  return absPath;
}

function toDto(row: {
  id: string;
  fileName: string;
  sizeBytes: number;
  packageHash: string;
  scope: string;
  sectionsJson: string;
  signed: boolean;
  trigger: string;
  status: string;
  createdBy: string;
  createdAt: Date;
  restoredAt: Date | null;
}): ScheduledBackupDto {
  return {
    id: row.id,
    fileName: row.fileName,
    sizeBytes: row.sizeBytes,
    packageHash: row.packageHash,
    scope: row.scope as PackageScope,
    sections: JSON.parse(row.sectionsJson || '[]') as PackageSection[],
    signed: row.signed,
    trigger: row.trigger as 'SCHEDULED' | 'MANUAL',
    status: row.status,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    restoredAt: row.restoredAt?.toISOString() ?? null,
  };
}

async function pruneOlderBackups(
  tenantId: string,
  websiteId: string,
  retentionCount: number
): Promise<number> {
  const all = await prisma.scheduledBackup.findMany({
    where: { tenantId, websiteId },
    select: { id: true, storagePath: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  const toDeleteIds = selectPrunableBackupIds(all, retentionCount);
  if (toDeleteIds.length === 0) return 0;

  const idSet = new Set(toDeleteIds);
  for (const row of all) {
    if (!idSet.has(row.id)) continue;
    try {
      const absPath = resolveExistingBackupPath(tenantId, row.storagePath);
      await fs.unlink(absPath);
    } catch {
      // ignore already-removed files
    }
  }

  await prisma.scheduledBackup.deleteMany({
    where: {
      id: { in: toDeleteIds },
      tenantId,
      websiteId,
    },
  });
  return toDeleteIds.length;
}

export async function runWebsiteWeeklyBackup(
  ctx: TenantRequestContext,
  options?: {
    trigger?: 'SCHEDULED' | 'MANUAL';
    logTrigger?: string;
    scheduleCron?: string;
    scope?: PackageScope;
    sections?: PackageSection[];
    signPackage?: boolean;
    retentionCount?: number;
    now?: Date;
  }
): Promise<ScheduledBackupDto> {
  await ensureWebsiteInDb(ctx);

  if (activeWebsiteBackupLocks.has(ctx.websiteId)) {
    throw new HttpApiError(
      409,
      'BACKUP_IN_PROGRESS',
      'Bu sayt üçün ehtiyat nüsxə prosesi hazırda icra olunur.'
    );
  }

  activeWebsiteBackupLocks.add(ctx.websiteId);
  const trigger = options?.trigger ?? 'MANUAL';
  const startedAt = options?.now ?? new Date();
  const scheduleCron = options?.scheduleCron ?? '0 3 * * 0';
  const logTrigger =
    options?.logTrigger ??
    (trigger === 'SCHEDULED' ? 'WEEKLY_SUNDAY_03' : 'MANUAL');

  const logEntry = await prisma.backupLog.create({
    data: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      scheduleCron,
      fileName: 'pending.weblive',
      storagePath: '',
      status: 'RUNNING',
      trigger: logTrigger,
      startedAt,
    },
  });

  try {
    const existingSchedule = await prisma.exportSchedule.findUnique({
      where: { websiteId: ctx.websiteId },
    });

    const scope: PackageScope =
      options?.scope ?? (existingSchedule?.scope as PackageScope | undefined) ?? 'full';
    const configuredSections = existingSchedule?.sectionsJson
      ? (JSON.parse(existingSchedule.sectionsJson) as PackageSection[])
      : [...ALL_PACKAGE_SECTIONS];
    const sections = resolveExportSections(scope, options?.sections ?? configuredSections);
    const signPackage = options?.signPackage ?? existingSchedule?.signPackage ?? true;
    const retentionCount = Math.min(
      52,
      Math.max(1, options?.retentionCount ?? existingSchedule?.retentionCount ?? 8)
    );

    const built = await buildExportZipBuffer(ctx, {
      scope,
      sections,
      signPackage,
      sourceKind: 'backup',
    });

    const uniqueSuffix = crypto.randomBytes(3).toString('hex');
    const diskFileName = `${built.fileName.replace(/\.weblive$/i, '')}-${uniqueSuffix}.weblive`;
    const { relPath, absPath, tenantDir } = resolveTenantBackupPath(
      ctx.tenantId,
      diskFileName
    );
    await fs.mkdir(tenantDir, { recursive: true });
    await fs.writeFile(absPath, built.buffer);

    const packageHash = sha256Hex(built.buffer);
    const now = options?.now ?? new Date();

    const created = await prisma.scheduledBackup.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        fileName: built.fileName,
        storagePath: relPath,
        sizeBytes: built.buffer.length,
        packageHash,
        scope,
        sectionsJson: JSON.stringify(sections),
        signed: signPackage,
        trigger,
        status: 'COMPLETED',
        createdBy: trigger === 'SCHEDULED' ? 'Avtomatik Planlayıcı' : ctx.actorName,
      },
    });

    if (existingSchedule) {
      const nextRunAt = existingSchedule.enabled
        ? computeNextWeeklyRunAt({
            dayOfWeek: existingSchedule.dayOfWeek,
            runHour: existingSchedule.runHour,
            timezone: existingSchedule.timezone,
            fromDate: now,
          })
        : null;

      await prisma.exportSchedule.update({
        where: { id: existingSchedule.id },
        data: {
          lastRunAt: now,
          lastStatus: 'SUCCESS',
          lastError: null,
          nextRunAt,
        },
      });
    } else {
      await prisma.exportSchedule.create({
        data: {
          tenantId: ctx.tenantId,
          websiteId: ctx.websiteId,
          enabled: false,
          cadence: 'WEEKLY',
          dayOfWeek: 0,
          runHour: 3,
          timezone: 'Asia/Baku',
          retentionCount,
          scope,
          sectionsJson: JSON.stringify(sections),
          signPackage,
          lastRunAt: now,
          lastStatus: 'SUCCESS',
          nextRunAt: null,
        },
      });
    }

    const prunedCount = await pruneOlderBackups(
      ctx.tenantId,
      ctx.websiteId,
      retentionCount
    );

    await prisma.packageAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        websiteId: ctx.websiteId,
        actorName: trigger === 'SCHEDULED' ? 'Avtomatik Planlayıcı' : ctx.actorName,
        actorRole: ctx.actorRole,
        action: trigger === 'SCHEDULED' ? 'WEEKLY_BACKUP_AUTO' : 'WEEKLY_BACKUP_MANUAL',
        packageHash,
        sectionsJson: JSON.stringify(sections),
        result: 'SUCCESS',
        details: `${built.fileName} (${built.buffer.length} B, saxlama=${retentionCount}, silinən köhnə=${prunedCount})`,
      },
    });

    await prisma.backupLog.update({
      where: { id: logEntry.id },
      data: {
        fileName: built.fileName,
        storagePath: relPath,
        sizeBytes: built.buffer.length,
        packageHash,
        status: 'SUCCESS',
        completedAt: now,
      },
    });

    return toDto(created);
  } catch (err) {
    const safeError =
      err instanceof Error ? err.message.slice(0, 240) : 'Yedəkləmə xətası';

    await prisma.backupLog
      .update({
        where: { id: logEntry.id },
        data: {
          status: 'FAILED',
          errorMessage: safeError,
          completedAt: new Date(),
        },
      })
      .catch(() => {});

    await prisma.exportSchedule
      .updateMany({
        where: { tenantId: ctx.tenantId, websiteId: ctx.websiteId },
        data: {
          lastStatus: 'FAILED',
          lastError: safeError,
        },
      })
      .catch(() => {});

    await prisma.packageAuditLog
      .create({
        data: {
          tenantId: ctx.tenantId,
          websiteId: ctx.websiteId,
          actorName: trigger === 'SCHEDULED' ? 'Avtomatik Planlayıcı' : ctx.actorName,
          actorRole: ctx.actorRole,
          action: trigger === 'SCHEDULED' ? 'WEEKLY_BACKUP_AUTO' : 'WEEKLY_BACKUP_MANUAL',
          sectionsJson: '[]',
          result: 'FAILED',
          details: safeError,
        },
      })
      .catch(() => {});

    throw err;
  } finally {
    activeWebsiteBackupLocks.delete(ctx.websiteId);
  }
}

export async function listScheduledBackups(
  ctx: TenantRequestContext
): Promise<ScheduledBackupDto[]> {
  await ensureWebsiteInDb(ctx);
  const rows = await prisma.scheduledBackup.findMany({
    where: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
    orderBy: { createdAt: 'desc' },
    take: 52,
  });
  return rows.map(toDto);
}

export async function getScheduledBackupFile(
  ctx: TenantRequestContext,
  backupId: string
): Promise<{ fileName: string; buffer: Buffer }> {
  await ensureWebsiteInDb(ctx);
  const row = await prisma.scheduledBackup.findFirst({
    where: {
      id: backupId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!row) {
    throw new HttpApiError(404, 'SCHEDULED_BACKUP_NOT_FOUND', 'Ehtiyat nüsxə arxivi tapılmadı');
  }
  const absPath = resolveExistingBackupPath(ctx.tenantId, row.storagePath);
  const buffer = await fs.readFile(absPath);
  return { fileName: row.fileName, buffer };
}

export async function restoreScheduledBackup(
  ctx: TenantRequestContext,
  backupId: string
) {
  const { fileName, buffer } = await getScheduledBackupFile(ctx, backupId);
  const analysis = await analyzeUploadedPackage(ctx, fileName, buffer);

  const job = await prisma.importJob.create({
    data: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      analysisId: analysis.analysisId,
      status: 'QUEUED',
      progress: 0,
      currentStep: 'queued',
      strategy: 'overwrite',
      clearMissing: true,
    },
  });

  await runImportJobById(ctx, job.id, {
    analysisId: analysis.analysisId,
    strategy: 'overwrite',
    clearMissing: true,
    sections: analysis.sections,
  });

  const restored = await prisma.scheduledBackup.update({
    where: { id: backupId },
    data: {
      status: 'RESTORED',
      restoredAt: new Date(),
    },
  });

  await prisma.packageAuditLog.create({
    data: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      actorName: ctx.actorName,
      actorRole: ctx.actorRole,
      action: 'WEEKLY_BACKUP_RESTORE',
      packageHash: restored.packageHash,
      sectionsJson: restored.sectionsJson,
      result: 'SUCCESS',
      details: `${restored.fileName} arxivindən bərpa edildi`,
    },
  });

  return {
    backupId: restored.id,
    status: restored.status,
    restoredAt: restored.restoredAt?.toISOString() ?? null,
    jobId: job.id,
  };
}

export async function deleteScheduledBackup(
  ctx: TenantRequestContext,
  backupId: string
): Promise<{ deleted: true; id: string }> {
  await ensureWebsiteInDb(ctx);
  const row = await prisma.scheduledBackup.findFirst({
    where: {
      id: backupId,
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
    },
  });
  if (!row) {
    throw new HttpApiError(404, 'SCHEDULED_BACKUP_NOT_FOUND', 'Ehtiyat nüsxə arxivi tapılmadı');
  }

  try {
    const absPath = resolveExistingBackupPath(ctx.tenantId, row.storagePath);
    await fs.unlink(absPath);
  } catch {
    // ignore missing file on disk
  }

  await prisma.scheduledBackup.delete({ where: { id: row.id } });

  await prisma.packageAuditLog.create({
    data: {
      tenantId: ctx.tenantId,
      websiteId: ctx.websiteId,
      actorName: ctx.actorName,
      actorRole: ctx.actorRole,
      action: 'WEEKLY_BACKUP_DELETE',
      packageHash: row.packageHash,
      sectionsJson: row.sectionsJson,
      result: 'SUCCESS',
      details: `${row.fileName} arxivi silindi`,
    },
  });

  return { deleted: true, id: row.id };
}

export async function processDueWeeklyBackups(now = new Date()): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
}> {
  const schedules = await prisma.exportSchedule.findMany({
    where: {
      enabled: true,
      nextRunAt: { lte: now },
    },
    include: {
      website: {
        include: { organization: true },
      },
    },
  });

  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  for (const sched of schedules) {
    if (!isScheduleDue(sched, now)) continue;
    processed++;

    const ctx: TenantRequestContext = {
      tenantId: sched.tenantId,
      websiteId: sched.websiteId,
      actorName: 'Avtomatik Planlayıcı',
      actorRole: 'SuperAdmin',
      tenantName: sched.website.organization.name,
      websiteName: sched.website.name,
      categoryId: sched.website.categoryId,
      subCategoryId: sched.website.subCategoryId,
    };

    try {
      await runWebsiteWeeklyBackup(ctx, {
        trigger: 'SCHEDULED',
        scope: sched.scope as PackageScope,
        sections: JSON.parse(sched.sectionsJson || '[]') as PackageSection[],
        signPackage: sched.signPackage,
        retentionCount: sched.retentionCount,
      });
      succeeded++;
    } catch {
      failed++;
      // Advance nextRunAt by 6 hours on failure so scheduler does not hammer every minute
      await prisma.exportSchedule
        .update({
          where: { id: sched.id },
          data: {
            nextRunAt: new Date(now.getTime() + 6 * 60 * 60 * 1000),
          },
        })
        .catch(() => {});
    }
  }

  return { processed, succeeded, failed };
}

export function startWeeklyBackupScheduler(intervalMs = 60_000): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    if (schedulerTickRunning) return;
    schedulerTickRunning = true;
    processDueWeeklyBackups()
      .catch((err) => {
        console.error('[Web Onlive] Weekly backup tick failed:', err);
      })
      .finally(() => {
        schedulerTickRunning = false;
      });
  }, intervalMs);
  schedulerTimer.unref?.();
}

export function stopWeeklyBackupScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
