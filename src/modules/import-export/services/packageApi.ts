import { useAuthStore } from '../../../lib/store/useAuthStore';
import type {
  ConflictStrategy,
  ImportSectionResult,
  PackageScope,
  PackageSection,
  PackageWarning,
  SectionDiffCount,
  SignatureStatus,
  ThemeDesignTokens,
} from '../../../lib/package-schema/types';

function buildContextHeaders(): Record<string, string> {
  const state = useAuthStore.getState();
  const org = state.getActiveOrganization();
  const site = state.getActiveWebsite();
  return {
    'X-Requested-With': 'XMLHttpRequest',
    'X-Tenant-Id': org.id,
    'X-Website-Id': site.id || `${org.id}-default-site`,
    'X-Actor-Name': encodeHeaderSafe(state.user.fullName),
    'X-Actor-Role': state.user.role,
    'X-Tenant-Name': encodeHeaderSafe(org.name),
    'X-Website-Name': encodeHeaderSafe(site.name),
    'X-Category-Id': site.categoryId || org.categoryId || 'diger-sayt-novleri',
    'X-Subcategory-Id': site.subCategoryId || org.subCategoryId || 'diger',
  };
}

function encodeHeaderSafe(str: string): string {
  const trimmed = str.trim();
  return trimmed ? encodeURIComponent(trimmed) : 'WebOnlive';
}

async function parseApiJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(text || `HTTP ${res.status}`);
  }
  if (!res.ok) {
    const errObj = parsed as { message?: string; error?: string };
    throw new Error(errObj.message || errObj.error || `HTTP ${res.status}`);
  }
  return parsed as T;
}

export interface ExportEstimateResponse {
  websiteName: string;
  scope: PackageScope;
  sections: PackageSection[];
  sectionCounts: Record<string, number>;
  assetCount: number;
  estimatedBytes: number;
  uncompressedBytes: number;
}

export interface AnalyzePackageResponse {
  analysisId: string;
  fileName: string;
  packageHash: string;
  formatVersion: string;
  migratedFrom: string;
  appliedMigrations: string[];
  packageScope: PackageScope;
  sourceKind: 'backup' | 'marketplace';
  signatureStatus: SignatureStatus;
  signatureMessage: string;
  sections: PackageSection[];
  recordCounts: Record<string, number>;
  assetCount: number;
  warnings: PackageWarning[];
}

export interface PreviewDiffResponse {
  analysisId: string;
  websiteName: string;
  signatureStatus: SignatureStatus;
  warnings: PackageWarning[];
  diffs: SectionDiffCount[];
  previewHtml: string;
}

export interface ImportJobStatusResponse {
  jobId: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  progress: number;
  currentStep: string;
  backupId?: string | null;
  errorMessage?: string | null;
  result?: {
    backupId: string;
    fileName: string;
    packageHash: string;
    strategy: ConflictStrategy;
    clearMissing: boolean;
    sectionResults: ImportSectionResult[];
    appliedAt: string;
  } | null;
}

export interface ThemeVersionItem {
  id: string;
  versionNumber: number;
  name: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  source: 'MANUAL' | 'IMPORT' | 'MARKETPLACE';
  createdBy: string;
  createdAt: string;
  publishedAt: string | null;
  tokens: ThemeDesignTokens;
}

export interface BackupSnapshotItem {
  id: string;
  packageName: string;
  packageHash: string;
  sections: PackageSection[];
  status: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  restoredAt: string | null;
}

export interface AuditLogItem {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  packageHash: string;
  sections: string[];
  result: string;
  details: string;
  createdAt: string;
}

export interface ExportScheduleItem {
  enabled: boolean;
  cadence: string;
  dayOfWeek: number;
  runHour: number;
  timezone: string;
  retentionCount: number;
  scope: PackageScope;
  sections: PackageSection[];
  signPackage: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: string;
  lastError: string | null;
}

export interface ScheduledBackupItem {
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

export interface BackupLogItem {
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

export async function fetchExportEstimate(payload: {
  scope: PackageScope;
  sections: PackageSection[];
}): Promise<ExportEstimateResponse> {
  const res = await fetch('/api/packages/export/estimate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload),
  });
  return parseApiJson<ExportEstimateResponse>(res);
}

export async function downloadExportPackage(payload: {
  scope: PackageScope;
  sections: PackageSection[];
  signPackage: boolean;
  sourceKind?: 'backup' | 'marketplace';
}): Promise<{ fileName: string; blob: Blob }> {
  const res = await fetch('/api/packages/export', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    await parseApiJson(res);
  }
  const headerName = res.headers.get('X-Package-Filename');
  const cd = res.headers.get('Content-Disposition') || '';
  const cdMatch = cd.match(/filename="([^"]+)"/);
  const fileName = headerName || cdMatch?.[1] || 'website-backup.weblive';
  const blob = await res.blob();
  return { fileName, blob };
}

export async function analyzePackageFile(file: File): Promise<AnalyzePackageResponse> {
  const form = new FormData();
  form.append('package', file, file.name);
  const res = await fetch('/api/packages/import/analyze', {
    method: 'POST',
    headers: {
      ...buildContextHeaders(),
    },
    body: form,
  });
  return parseApiJson<AnalyzePackageResponse>(res);
}

export async function fetchImportPreview(payload: {
  analysisId: string;
  sections?: PackageSection[];
}): Promise<PreviewDiffResponse> {
  const res = await fetch('/api/packages/import/preview', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload),
  });
  return parseApiJson<PreviewDiffResponse>(res);
}

export async function startImportApply(payload: {
  analysisId: string;
  strategy: ConflictStrategy;
  clearMissing: boolean;
  sections?: PackageSection[];
}): Promise<{ jobId: string; status: string }> {
  const res = await fetch('/api/packages/import/apply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload),
  });
  return parseApiJson<{ jobId: string; status: string }>(res);
}

export async function fetchImportJobStatus(
  jobId: string
): Promise<ImportJobStatusResponse> {
  const res = await fetch(`/api/packages/jobs/${encodeURIComponent(jobId)}`, {
    headers: buildContextHeaders(),
  });
  return parseApiJson<ImportJobStatusResponse>(res);
}

export async function rollbackBackupById(backupId: string): Promise<{ backupId: string; status: string }> {
  const res = await fetch(
    `/api/packages/import/rollback/${encodeURIComponent(backupId)}`,
    {
      method: 'POST',
      headers: buildContextHeaders(),
    }
  );
  return parseApiJson<{ backupId: string; status: string }>(res);
}

export async function fetchThemeVersions(websiteId: string): Promise<{
  activeThemeVersionId: string | null;
  versions: ThemeVersionItem[];
}> {
  const res = await fetch(
    `/api/packages/themes/${encodeURIComponent(websiteId)}/versions`,
    { headers: buildContextHeaders() }
  );
  return parseApiJson(res);
}

export async function rollbackThemeToVersion(
  websiteId: string,
  versionId: string
): Promise<{ id: string; versionNumber: number; name: string; status: string }> {
  const res = await fetch(
    `/api/packages/themes/${encodeURIComponent(websiteId)}/rollback/${encodeURIComponent(versionId)}`,
    {
      method: 'POST',
      headers: buildContextHeaders(),
    }
  );
  return parseApiJson(res);
}

export async function fetchBackups(): Promise<{ backups: BackupSnapshotItem[] }> {
  const res = await fetch('/api/packages/backups', {
    headers: buildContextHeaders(),
  });
  return parseApiJson(res);
}

export async function fetchAuditLogs(): Promise<{ logs: AuditLogItem[] }> {
  const res = await fetch('/api/packages/audit', {
    headers: buildContextHeaders(),
  });
  return parseApiJson(res);
}

export async function fetchExportSchedule(): Promise<ExportScheduleItem> {
  const res = await fetch('/api/packages/schedule', {
    headers: buildContextHeaders(),
  });
  return parseApiJson(res);
}

export async function saveExportSchedule(payload: {
  enabled: boolean;
  dayOfWeek?: number;
  runHour?: number;
  timezone?: string;
  retentionCount?: number;
  scope?: PackageScope;
  sections?: PackageSection[];
  signPackage?: boolean;
}): Promise<ExportScheduleItem> {
  const res = await fetch('/api/packages/schedule', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function runWeeklyBackupNow(payload?: {
  scope?: PackageScope;
  sections?: PackageSection[];
  signPackage?: boolean;
  retentionCount?: number;
}): Promise<ScheduledBackupItem> {
  const res = await fetch('/api/packages/schedule/run-now', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload ?? {}),
  });
  return parseApiJson(res);
}

export async function fetchScheduledBackups(): Promise<{
  backups: ScheduledBackupItem[];
}> {
  const res = await fetch('/api/packages/schedule/backups', {
    headers: buildContextHeaders(),
  });
  return parseApiJson(res);
}

export async function downloadScheduledBackupFile(
  backupId: string
): Promise<{ fileName: string; blob: Blob }> {
  const res = await fetch(
    `/api/packages/schedule/backups/${encodeURIComponent(backupId)}/download`,
    {
      headers: buildContextHeaders(),
    }
  );
  if (!res.ok) {
    await parseApiJson(res);
  }
  const headerName = res.headers.get('X-Package-Filename');
  const cd = res.headers.get('Content-Disposition') || '';
  const cdMatch = cd.match(/filename="([^"]+)"/);
  const fileName = headerName || cdMatch?.[1] || 'weekly-backup.weblive';
  const blob = await res.blob();
  return { fileName, blob };
}

export async function restoreScheduledBackupById(backupId: string): Promise<{
  backupId: string;
  status: string;
  restoredAt: string | null;
  jobId: string;
}> {
  const res = await fetch(
    `/api/packages/schedule/backups/${encodeURIComponent(backupId)}/restore`,
    {
      method: 'POST',
      headers: buildContextHeaders(),
    }
  );
  return parseApiJson(res);
}

export async function deleteScheduledBackupById(backupId: string): Promise<{
  deleted: true;
  id: string;
}> {
  const res = await fetch(
    `/api/packages/schedule/backups/${encodeURIComponent(backupId)}`,
    {
      method: 'DELETE',
      headers: buildContextHeaders(),
    }
  );
  return parseApiJson(res);
}

export async function fetchBackupLogs(): Promise<{
  cron: string;
  nextSunday03At: string;
  logs: BackupLogItem[];
}> {
  const res = await fetch('/api/packages/backup-logs', {
    headers: buildContextHeaders(),
  });
  return parseApiJson(res);
}
