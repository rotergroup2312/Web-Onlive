import { useAuthStore } from '../../../lib/store/useAuthStore';
import type {
  PlatformProviderKey,
  PlatformSettingMutationPayload,
  PlatformSettingRecordDto,
  PlatformSettingsOverviewDto,
  PlatformSettingTestResultDto,
} from '../types';

function encodeHeaderSafe(str: string): string {
  const trimmed = str.trim();
  return trimmed ? encodeURIComponent(trimmed) : 'WebOnlive';
}

function buildContextHeaders(): Record<string, string> {
  const state = useAuthStore.getState();
  const org = state.getActiveOrganization();
  const site = state.getActiveWebsite();
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    'X-Tenant-Id': org.id,
    'X-Website-Id': site.id || `${org.id}-default-site`,
    'X-Actor-Name': encodeHeaderSafe(state.user.fullName),
    'X-Actor-Role': state.user.role,
    'X-Tenant-Name': encodeHeaderSafe(org.name),
    'X-Website-Name': encodeHeaderSafe(site.name),
  };
  if (state.sessionToken) {
    headers['Authorization'] = `Bearer ${state.sessionToken}`;
  }
  return headers;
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
    const errObj = parsed as {
      message?: string;
      error?: string;
      issues?: Array<{ path?: string; message?: string }>;
    };
    const issueMsg = errObj.issues?.[0]?.message;
    throw new Error(issueMsg || errObj.message || errObj.error || `HTTP ${res.status}`);
  }
  return parsed as T;
}

export async function fetchPlatformSettings(): Promise<PlatformSettingsOverviewDto> {
  const res = await fetch('/api/platform-settings', {
    method: 'GET',
    credentials: 'same-origin',
    headers: buildContextHeaders(),
  });
  return parseApiJson<PlatformSettingsOverviewDto>(res);
}

export async function savePlatformSettingApi<K extends PlatformProviderKey>(
  providerKey: K,
  payload: PlatformSettingMutationPayload
): Promise<PlatformSettingRecordDto<K>> {
  const res = await fetch(`/api/platform-settings/${encodeURIComponent(providerKey)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ setting: PlatformSettingRecordDto<K> }>(res);
  return data.setting;
}

export async function clearPlatformSecretApi<K extends PlatformProviderKey>(
  providerKey: K
): Promise<PlatformSettingRecordDto<K>> {
  const res = await fetch(
    `/api/platform-settings/${encodeURIComponent(providerKey)}/secret`,
    {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: buildContextHeaders(),
    }
  );
  const data = await parseApiJson<{ setting: PlatformSettingRecordDto<K> }>(res);
  return data.setting;
}

export async function testPlatformSettingApi(
  providerKey: PlatformProviderKey,
  optionalDraft?: { config?: Record<string, unknown>; secret?: string }
): Promise<PlatformSettingTestResultDto> {
  const res = await fetch(
    `/api/platform-settings/${encodeURIComponent(providerKey)}/test`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...buildContextHeaders(),
      },
      body: JSON.stringify(optionalDraft ?? {}),
    }
  );
  const data = await parseApiJson<{ result: PlatformSettingTestResultDto }>(res);
  return data.result;
}
