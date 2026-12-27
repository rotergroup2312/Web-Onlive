import { useAuthStore } from '../../../lib/store/useAuthStore';
import type {
  ModuleZipUploadResult,
  SiteModuleItem,
  SiteModuleVersionItem,
  TsCompileResult,
} from '../types';
import type { SiteModuleMutationInput } from '../../../server/services/siteModulesService';

function encodeHeaderSafe(str: string): string {
  const trimmed = str.trim();
  return trimmed ? encodeURIComponent(trimmed) : 'WebOnlive';
}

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

export async function fetchSiteModules(): Promise<SiteModuleItem[]> {
  const res = await fetch('/api/site-modules', {
    method: 'GET',
    headers: buildContextHeaders(),
  });
  const data = await parseApiJson<{ modules: SiteModuleItem[] }>(res);
  return Array.isArray(data.modules) ? data.modules : [];
}

export async function createSiteModuleApi(
  payload: SiteModuleMutationInput
): Promise<SiteModuleItem> {
  const res = await fetch('/api/site-modules', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ module: SiteModuleItem }>(res);
  return data.module;
}

export async function updateSiteModuleApi(
  moduleId: string,
  payload: SiteModuleMutationInput
): Promise<SiteModuleItem> {
  const res = await fetch(`/api/site-modules/${encodeURIComponent(moduleId)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ module: SiteModuleItem }>(res);
  return data.module;
}

export async function deleteSiteModuleApi(moduleId: string): Promise<void> {
  const res = await fetch(`/api/site-modules/${encodeURIComponent(moduleId)}`, {
    method: 'DELETE',
    headers: buildContextHeaders(),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function compileModuleTypeScriptApi(
  tsCode: string
): Promise<TsCompileResult> {
  const res = await fetch('/api/site-modules/compile-ts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify({ tsCode }),
  });
  return parseApiJson<TsCompileResult>(res);
}

export async function uploadModuleZipApi(
  file: File
): Promise<ModuleZipUploadResult> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch('/api/site-modules/upload-zip', {
    method: 'POST',
    headers: buildContextHeaders(),
    body: formData,
  });
  return parseApiJson<ModuleZipUploadResult>(res);
}

export async function fetchSiteModuleVersionsApi(
  moduleId: string
): Promise<SiteModuleVersionItem[]> {
  const res = await fetch(
    `/api/site-modules/${encodeURIComponent(moduleId)}/versions`,
    {
      method: 'GET',
      headers: buildContextHeaders(),
    }
  );
  const data = await parseApiJson<{ versions: SiteModuleVersionItem[] }>(res);
  return Array.isArray(data.versions) ? data.versions : [];
}

export async function rollbackSiteModuleVersionApi(
  moduleId: string,
  versionId: string
): Promise<{ module: SiteModuleItem; versions: SiteModuleVersionItem[] }> {
  const res = await fetch(
    `/api/site-modules/${encodeURIComponent(moduleId)}/rollback/${encodeURIComponent(
      versionId
    )}`,
    {
      method: 'POST',
      headers: buildContextHeaders(),
    }
  );
  return parseApiJson<{ module: SiteModuleItem; versions: SiteModuleVersionItem[] }>(
    res
  );
}
