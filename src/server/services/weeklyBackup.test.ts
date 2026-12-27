import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../db/prisma';
import { BACKUPS_STORAGE_ROOT, bootstrapDatabase } from '../db/bootstrap';
import type { TenantRequestContext } from '../security/middleware';
import {
  computeNextWeeklyRunAt,
  isScheduleDue,
  selectPrunableBackupIds,
} from './backupScheduleMath';
import { updateExportSchedule } from './exportService';
import {
  deleteScheduledBackup,
  getScheduledBackupFile,
  listScheduledBackups,
  processDueWeeklyBackups,
  restoreScheduledBackup,
  runWebsiteWeeklyBackup,
} from './weeklyBackupService';
import {
  WEEKLY_BACKUP_CRON,
  getNextSundayAt03,
  isSunday03Window,
  listBackupLogs,
  runSunday03BackupSweep,
} from '../../lib/backup-scheduler';

test('computeNextWeeklyRunAt schedules future occurrence in Asia/Baku timezone', () => {
  // 2026-11-28T06:00:00Z = Saturday 10:00 in Asia/Baku (UTC+4)
  const satMorningBaku = new Date('2026-11-28T06:00:00Z');

  // Target: Saturday (6) at 14:00 Baku -> same day 10:00Z
  const sameDayLater = computeNextWeeklyRunAt({
    dayOfWeek: 6,
    runHour: 14,
    timezone: 'Asia/Baku',
    fromDate: satMorningBaku,
  });
  assert.equal(sameDayLater.toISOString(), '2026-11-28T10:00:00.000Z');

  // Target: Saturday (6) at 09:00 Baku -> already passed today, must schedule next Saturday 05:00Z
  const nextWeek = computeNextWeeklyRunAt({
    dayOfWeek: 6,
    runHour: 9,
    timezone: 'Asia/Baku',
    fromDate: satMorningBaku,
  });
  assert.equal(nextWeek.toISOString(), '2026-12-05T05:00:00.000Z');

  // Target: Sunday (0) at 03:00 Baku -> 2026-11-28 23:00Z
  const sundayBaku = computeNextWeeklyRunAt({
    dayOfWeek: 0,
    runHour: 3,
    timezone: 'Asia/Baku',
    fromDate: satMorningBaku,
  });
  assert.equal(sundayBaku.toISOString(), '2026-11-28T23:00:00.000Z');
});

test('isScheduleDue and selectPrunableBackupIds enforce due checks and retention limit', () => {
  const now = new Date('2026-11-28T10:00:00Z');
  assert.equal(
    isScheduleDue({ enabled: false, nextRunAt: new Date('2026-11-28T09:00:00Z') }, now),
    false
  );
  assert.equal(
    isScheduleDue({ enabled: true, nextRunAt: new Date('2026-11-28T10:01:00Z') }, now),
    false
  );
  assert.equal(
    isScheduleDue({ enabled: true, nextRunAt: new Date('2026-11-28T09:59:00Z') }, now),
    true
  );

  const prunable = selectPrunableBackupIds(
    [
      { id: 'b1', createdAt: new Date('2026-11-01T00:00:00Z') },
      { id: 'b2', createdAt: new Date('2026-11-08T00:00:00Z') },
      { id: 'b3', createdAt: new Date('2026-11-15T00:00:00Z') },
    ],
    2
  );
  assert.deepEqual(prunable, ['b1']);
});

test('Weekly backup lifecycle: manual archive, scheduler execution, retention pruning, tenant isolation, and restore', async () => {
  await bootstrapDatabase();

  const tenantCtx: TenantRequestContext = {
    tenantId: 'org-weekly-test',
    websiteId: 'site-weekly-test',
    actorName: 'Elvin Məmmədov',
    actorRole: 'SuperAdmin',
    tenantName: 'Weekly Test MMC',
    websiteName: 'weeklytest.az',
  };

  const otherTenantCtx: TenantRequestContext = {
    tenantId: 'org-baku-elektronika',
    websiteId: 'site-baku-main',
    actorName: 'Digər İstifadəçi',
    actorRole: 'SuperAdmin',
  };

  // Cleanup any prior run state for clean test isolation
  await prisma.scheduledBackup.deleteMany({
    where: { tenantId: tenantCtx.tenantId, websiteId: tenantCtx.websiteId },
  });
  await prisma.exportSchedule.deleteMany({
    where: { tenantId: tenantCtx.tenantId, websiteId: tenantCtx.websiteId },
  });

  // 1. Configure schedule with retentionCount=2
  const savedSchedule = await updateExportSchedule(tenantCtx, {
    enabled: true,
    dayOfWeek: 3,
    runHour: 4,
    timezone: 'Asia/Baku',
    retentionCount: 2,
    scope: 'full',
    signPackage: true,
  });
  assert.equal(savedSchedule.enabled, true);
  assert.equal(savedSchedule.dayOfWeek, 3);
  assert.equal(savedSchedule.runHour, 4);
  assert.equal(savedSchedule.retentionCount, 2);
  assert.ok(savedSchedule.nextRunAt);

  // 2. Run instant manual backup
  const manualArchive = await runWebsiteWeeklyBackup(tenantCtx, {
    trigger: 'MANUAL',
    retentionCount: 2,
  });
  assert.equal(manualArchive.trigger, 'MANUAL');
  assert.equal(manualArchive.signed, true);
  assert.ok(manualArchive.sizeBytes > 200);

  // Verify tenant file download & cross-tenant isolation
  const downloaded = await getScheduledBackupFile(tenantCtx, manualArchive.id);
  assert.equal(downloaded.buffer.subarray(0, 2).toString('utf8'), 'PK');
  await assert.rejects(
    () => getScheduledBackupFile(otherTenantCtx, manualArchive.id),
    /tapılmadı/
  );

  // 3. Simulate due weekly schedule & run scheduler tick
  await prisma.exportSchedule.update({
    where: { websiteId: tenantCtx.websiteId },
    data: { nextRunAt: new Date(Date.now() - 60_000) },
  });
  const tickSummary = await processDueWeeklyBackups(new Date());
  assert.ok(tickSummary.processed >= 1);
  assert.ok(tickSummary.succeeded >= 1);

  const afterAuto = await listScheduledBackups(tenantCtx);
  assert.equal(afterAuto.length, 2);
  assert.ok(afterAuto.some((b) => b.trigger === 'SCHEDULED'));

  const updatedSched = await prisma.exportSchedule.findUnique({
    where: { websiteId: tenantCtx.websiteId },
  });
  assert.equal(updatedSched?.lastStatus, 'SUCCESS');
  assert.ok(updatedSched?.nextRunAt && updatedSched.nextRunAt.getTime() > Date.now());

  // 4. Trigger 3rd backup and verify oldest archive is pruned from DB and disk
  await new Promise((r) => setTimeout(r, 15));
  await runWebsiteWeeklyBackup(tenantCtx, {
    trigger: 'MANUAL',
    retentionCount: 2,
  });
  const afterPrune = await listScheduledBackups(tenantCtx);
  assert.equal(afterPrune.length, 2);
  assert.equal(
    afterPrune.some((b) => b.id === manualArchive.id),
    false
  );

  // Verify remaining files exist inside BACKUPS_STORAGE_ROOT/<tenantId>/
  const tenantBackupDir = path.join(BACKUPS_STORAGE_ROOT, tenantCtx.tenantId);
  const diskFiles = await fs.readdir(tenantBackupDir);
  assert.equal(diskFiles.length, 2);

  // 5. Restore from latest archive and verify status + rollback snapshot created
  const latestArchive = afterPrune[0];
  const restoreRes = await restoreScheduledBackup(tenantCtx, latestArchive.id);
  assert.equal(restoreRes.status, 'RESTORED');
  assert.ok(restoreRes.restoredAt);

  // Cleanup deleted archive
  const delRes = await deleteScheduledBackup(tenantCtx, latestArchive.id);
  assert.equal(delRes.deleted, true);

  // Clean up test org data
  await prisma.backupLog.deleteMany({
    where: { tenantId: tenantCtx.tenantId },
  });
  await prisma.scheduledBackup.deleteMany({
    where: { tenantId: tenantCtx.tenantId },
  });
  await prisma.exportSchedule.deleteMany({
    where: { tenantId: tenantCtx.tenantId },
  });
  await fs.rm(tenantBackupDir, { recursive: true, force: true });
});

test('src/lib/backup-scheduler.ts runs Sunday 03:00 Baku sweep and logs to BackupLog idempotently', async () => {
  await bootstrapDatabase();

  assert.equal(WEEKLY_BACKUP_CRON, '0 3 * * 0');

  // 2026-11-28T23:15:00Z = Sunday 2026-11-29 03:15 in Asia/Baku (UTC+4)
  const sunday0315Baku = new Date('2026-11-28T23:15:00Z');
  assert.equal(isSunday03Window(sunday0315Baku, 'Asia/Baku'), true);
  assert.equal(isSunday03Window(new Date('2026-11-28T10:00:00Z'), 'Asia/Baku'), false);

  const nextSun = getNextSundayAt03(new Date('2026-11-28T10:00:00Z'), 'Asia/Baku');
  assert.equal(nextSun.toISOString(), '2026-11-28T23:00:00.000Z');

  const testTenant = 'org-sunday-cron-test';
  const testSite = 'site-sunday-cron-test';

  await prisma.backupLog.deleteMany({ where: { tenantId: testTenant } });
  await prisma.scheduledBackup.deleteMany({ where: { tenantId: testTenant } });
  await prisma.exportSchedule.deleteMany({ where: { tenantId: testTenant } });

  // Seed a clean tenant/website in DB
  await runWebsiteWeeklyBackup(
    {
      tenantId: testTenant,
      websiteId: testSite,
      actorName: 'Test Admin',
      actorRole: 'SuperAdmin',
      tenantName: 'Sunday Cron Test MMC',
      websiteName: 'sundaytest.az',
    },
    { trigger: 'MANUAL' }
  );

  // Enable schedule on that site so opt-out check passes
  await prisma.exportSchedule.update({
    where: { websiteId: testSite },
    data: { enabled: true },
  });

  // Run Sunday 03:00 sweep at Sunday 03:15 Baku
  const sweep1 = await runSunday03BackupSweep(sunday0315Baku, {
    tenantId: testTenant,
    websiteId: testSite,
  });
  assert.equal(sweep1.cron, '0 3 * * 0');
  assert.equal(sweep1.sundayTenantsBackedUp, 1);

  const logsAfterFirst = await listBackupLogs(testTenant, testSite);
  assert.ok(logsAfterFirst.some((l) => l.trigger === 'WEEKLY_SUNDAY_03' && l.status === 'SUCCESS'));
  assert.ok(logsAfterFirst[0].storagePath.startsWith(`${testTenant}/`));

  // Running again 10 minutes later in same Sunday 03:00 window should be idempotent (0 duplicates)
  const sweep2 = await runSunday03BackupSweep(
    new Date(sunday0315Baku.getTime() + 10 * 60_000),
    { tenantId: testTenant, websiteId: testSite }
  );
  assert.equal(sweep2.sundayTenantsBackedUp, 0);

  // Cleanup
  await prisma.backupLog.deleteMany({ where: { tenantId: testTenant } });
  await prisma.scheduledBackup.deleteMany({ where: { tenantId: testTenant } });
  await prisma.exportSchedule.deleteMany({ where: { tenantId: testTenant } });
  await fs.rm(path.join(BACKUPS_STORAGE_ROOT, testTenant), {
    recursive: true,
    force: true,
  });
});
