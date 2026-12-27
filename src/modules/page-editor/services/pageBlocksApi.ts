import { useAuthStore } from '../../../lib/store/useAuthStore';
import type { PageBlock } from '../types';

export interface PublishStatusResponse {
  status: 'published' | 'draft';
  versionNumber: number | null;
  publishedAt: string | null;
  publishedBlocksHash: string | null;
  publishedBlocksJson: string | null;
}

export interface PublishSiteResponse {
  publishId: string;
  versionNumber: number;
  status: 'published';
  publishedAt: string;
  blocksHash: string;
  blocks: PageBlock[];
  publishedHtml: string;
  deployHookStatus: 'skipped' | 'triggered' | 'failed';
}

export interface PublishedSiteSnapshotResponse {
  versionNumber: number;
  publishedAt: string;
  publishedHtml: string;
  status: string;
}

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

export async function fetchWebsitePageBlocks(): Promise<{
  blocks: PageBlock[];
  publishStatus: PublishStatusResponse;
}> {
  const res = await fetch('/api/page-blocks', {
    method: 'GET',
    headers: buildContextHeaders(),
  });
  const data = await parseApiJson<{
    blocks: PageBlock[];
    publishStatus?: PublishStatusResponse;
  }>(res);
  return {
    blocks: Array.isArray(data.blocks) ? data.blocks : [],
    publishStatus: data.publishStatus ?? {
      status: 'draft',
      versionNumber: null,
      publishedAt: null,
      publishedBlocksHash: null,
      publishedBlocksJson: null,
    },
  };
}

export async function saveWebsitePageBlocks(
  blocks: PageBlock[]
): Promise<{ savedCount: number; blocks: PageBlock[] }> {
  const res = await fetch('/api/page-blocks', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify({ blocks }),
  });
  return parseApiJson<{ savedCount: number; blocks: PageBlock[] }>(res);
}

export async function publishWebsiteSite(
  blocks: PageBlock[]
): Promise<PublishSiteResponse> {
  const res = await fetch('/api/page-blocks/publish', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildContextHeaders(),
    },
    body: JSON.stringify({ blocks }),
  });
  return parseApiJson<PublishSiteResponse>(res);
}

export async function fetchLatestPublishedSite(): Promise<PublishedSiteSnapshotResponse> {
  const res = await fetch('/api/page-blocks/published', {
    method: 'GET',
    headers: buildContextHeaders(),
  });
  return parseApiJson<PublishedSiteSnapshotResponse>(res);
}
