import { useAuthStore } from '../../../lib/store/useAuthStore';
import type { MediaItemMutationInput } from '../../../server/services/mediaLibraryService';
import type { MediaFileUploadResult, MediaLibraryItemDto } from '../types';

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

export async function fetchMediaLibraryItems(): Promise<MediaLibraryItemDto[]> {
  const res = await fetch('/api/media-library', {
    method: 'GET',
    headers: buildContextHeaders(),
  });
  const data = await parseApiJson<{ items: MediaLibraryItemDto[] }>(res);
  return Array.isArray(data.items) ? data.items : [];
}

export async function uploadMediaFileApi(
  file: File
): Promise<MediaFileUploadResult> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch('/api/media-library/upload', {
    method: 'POST',
    headers: buildContextHeaders(),
    body: formData,
  });
  return parseApiJson<MediaFileUploadResult>(res);
}

export async function createMediaItemApi(
  payload: MediaItemMutationInput
): Promise<MediaLibraryItemDto> {
  const res = await fetch('/api/media-library', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ item: MediaLibraryItemDto }>(res);
  return data.item;
}

export async function updateMediaItemApi(
  itemId: string,
  payload: MediaItemMutationInput
): Promise<MediaLibraryItemDto> {
  const res = await fetch(`/api/media-library/${encodeURIComponent(itemId)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ item: MediaLibraryItemDto }>(res);
  return data.item;
}

export async function deleteMediaItemApi(itemId: string): Promise<void> {
  const res = await fetch(`/api/media-library/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    headers: buildContextHeaders(),
  });
  await parseApiJson<{ ok: boolean }>(res);
}
