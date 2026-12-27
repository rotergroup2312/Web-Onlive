import { prisma } from '../server/db/prisma';
import { bootstrapDatabase } from '../server/db/bootstrap';
import type { TenantRequestContext } from '../server/security/middleware';
import { ALL_PACKAGE_SECTIONS } from './package-schema/types';
import { computeNextWeeklyRunAt } from '../server/services/backupScheduleMath';
import {
  processDueWeeklyBackups,
  runWebsiteWeeklyBackup,
  type ScheduledBackupDto,
} from '../server/services/weeklyBackupService';

export const WEEKLY_BACKUP_CRON = '0 3 * * 0'; // Hər bazar günü gecə saat 03:00
export const DEFAULT_BACKUP_DAY_OF_WEEK = 0; // Bazar günü (Sunday)
export const DEFAULT_BACKUP_HOUR = 3; // 03:00
export const DEFAULT_BACKUP_TIMEZONE = 'Asia/Baku';

export interface BackupLogDto {
  id: string;
  tenantId: string;
  websiteId: string;
  scheduleCron: string;
  fileName: string;
  storagePath: string;
  sizeBytes: number;
  packageHash: string;
  status: string;
  trigger: string;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
}

export interface SundayBackupSweepResult {
  executedAt: string;
  cron: string;
  nextSunday03At: string;
  customSchedulesProcessed: number;
  sundayTenantsBackedUp: number;
  failed: number;
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let isTickActive = false;

/**
 * Computes the next Sunday 03:00:00 occurrence in the given timezone (default Asia/Baku).
 */
export function getNextSundayAt03(
  fromDate = new Date(),
  timeZone = DEFAULT_BACKUP_TIMEZONE
): Date {
  return computeNextWeeklyRunAt({
    dayOfWeek: DEFAULT_BACKUP_DAY_OF_WEEK,
    runHour: DEFAULT_BACKUP_HOUR,
    timezone: timeZone,
    fromDate,
  });
}

/**
 * Checks whether the provided timestamp falls inside Sunday 03:00–03:59 in the target timezone.
 */
export function isSunday03Window(
  date = new Date(),
  timeZone = DEFAULT_BACKUP_TIMEZONE
): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const weekday = parts.find((p) => p.type === 'weekday')?.value;
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '-1');
  const hour = rawHour === 24 ? 0 : rawHour;

  return weekday === 'Sun' && hour === DEFAULT_BACKUP_HOUR;
}

/**
 * Packages all data for the specified tenant/website into `.weblive` format inside storage
 * and records both `ScheduledBackup` and `BackupLog`.
 */
export async function backupTenantToStorage(
  ctx: TenantRequestContext,
  options?: {
    trigger?: 'SCHEDULED' | 'MANUAL';
    logTrigger?: string;
    retentionCount?: number;
    now?: Date;
  }
): Promise<ScheduledBackupDto> {
  return runWebsiteWeeklyBackup(ctx, {
    trigger: options?.trigger ?? 'SCHEDULED',
    logTrigger: options?.logTrigger ?? 'WEEKLY_SUNDAY_03',
    scheduleCron: WEEKLY_BACKUP_CRON,
    scope: 'full',
    sections: [...ALL_PACKAGE_SECTIONS],
    signPackage: true,
    retentionCount: options?.retentionCount ?? 8,
    now: options?.now,
  });
}

/**
 * Background task sweep:
 * 1) Processes any custom due `ExportSchedule` records.
 * 2) When inside Sunday 03:00 window (or `force: true`), packages every active tenant's
 *    websites in `.weblive` format into storage and logs results to `BackupLog`.
 *    Uses a 12-hour idempotency window so the same Sunday slot never creates duplicates.
 */
export async function runSunday03BackupSweep(
  now = new Date(),
  options?: {
    force?: boolean;
    tenantId?: string;
    websiteId?: string;
  }
): Promise<SundayBackupSweepResult> {
  await bootstrapDatabase();

  const dueSummary = await processDueWeeklyBackups(now);
  let sundayTenantsBackedUp = 0;
  let failed = dueSummary.failed;

  const inSundayWindow = isSunday03Window(now, DEFAULT_BACKUP_TIMEZONE);
  if (inSundayWindow || options?.force) {
    const websites = await prisma.website.findMany({
      where: {
        ...(options?.tenantId ? { organizationId: options.tenantId } : {}),
        ...(options?.websiteId ? { id: options.websiteId } : {}),
      },
      include: {
        organization: true,
        exportSchedule: true,
      },
    });

    const twelveHoursAgo = new Date(now.getTime() - 12 * 60 * 60 * 1000);

    for (const site of websites) {
      // Respect explicit opt-out if user configured ExportSchedule with enabled=false
      if (site.exportSchedule && site.exportSchedule.enabled === false && !options?.force) {
        continue;
      }

      // Idempotency: skip if already backed up in this Sunday 03:00 window
      if (!options?.force) {
        const recentLog = await prisma.backupLog.findFirst({
          where: {
            tenantId: site.organizationId,
            websiteId: site.id,
            trigger: 'WEEKLY_SUNDAY_03',
            status: 'SUCCESS',
            startedAt: { gte: twelveHoursAgo },
          },
        });
        if (recentLog) continue;
      }

      const ctx: TenantRequestContext = {
        tenantId: site.organizationId,
        websiteId: site.id,
        actorName: 'Həftəlik Planlayıcı (Bazar 03:00)',
        actorRole: 'SuperAdmin',
        tenantName: site.organization.name,
        websiteName: site.name,
        categoryId: site.categoryId,
        subCategoryId: site.subCategoryId,
      };

      try {
        await backupTenantToStorage(ctx, {
          trigger: 'SCHEDULED',
          logTrigger: 'WEEKLY_SUNDAY_03',
          retentionCount: site.exportSchedule?.retentionCount ?? 8,
          now,
        });
        sundayTenantsBackedUp++;
      } catch {
        failed++;
      }
    }
  }

  return {
    executedAt: now.toISOString(),
    cron: WEEKLY_BACKUP_CRON,
    nextSunday03At: getNextSundayAt03(now, DEFAULT_BACKUP_TIMEZONE).toISOString(),
    customSchedulesProcessed: dueSummary.succeeded,
    sundayTenantsBackedUp,
    failed,
  };
}

export async function listBackupLogs(
  tenantId: string,
  websiteId?: string
): Promise<BackupLogDto[]> {
  const rows = await prisma.backupLog.findMany({
    where: {
      tenantId,
      ...(websiteId ? { websiteId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  return rows.map((r) => ({
    id: r.id,
    tenantId: r.tenantId,
    websiteId: r.websiteId,
    scheduleCron: r.scheduleCron,
    fileName: r.fileName,
    storagePath: r.storagePath,
    sizeBytes: r.sizeBytes,
    packageHash: r.packageHash,
    status: r.status,
    trigger: r.trigger,
    errorMessage: r.errorMessage ?? null,
    startedAt: r.startedAt.toISOString(),
    completedAt: r.completedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

/**
 * Starts the background task scheduler checking every minute (default 60s)
 * for Sunday 03:00 Asia/Baku weekly backups and any custom due schedules.
 */
export function startBackupScheduler(intervalMs = 60_000): {
  cron: string;
  nextSunday03At: string;
} {
  if (!schedulerTimer) {
    schedulerTimer = setInterval(() => {
      if (isTickActive) return;
      isTickActive = true;
      runSunday03BackupSweep(new Date())
        .catch((err) => {
          console.error('[BackupScheduler] Sunday 03:00 sweep error:', err);
        })
        .finally(() => {
          isTickActive = false;
        });
    }, intervalMs);
    schedulerTimer.unref?.();
  }

  return {
    cron: WEEKLY_BACKUP_CRON,
    nextSunday03At: getNextSundayAt03(new Date(), DEFAULT_BACKUP_TIMEZONE).toISOString(),
  };
}

export function stopBackupScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
