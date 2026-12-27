export const MEDIA_UPLOAD_LIMITS = {
  MAX_FILE_BYTES: 10 * 1024 * 1024, // 10 MB
  ALLOWED_EXTENSIONS: [
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.gif',
    '.svg',
    '.pdf',
    '.woff2',
  ] as const,
} as const;

export function getMediaFileExtension(fileName: string): string {
  const base = fileName.trim().split('/').pop()?.split('\\').pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot).toLowerCase();
}

export function isAllowedMediaExtension(fileName: string): boolean {
  const ext = getMediaFileExtension(fileName);
  return (MEDIA_UPLOAD_LIMITS.ALLOWED_EXTENSIONS as readonly string[]).includes(ext);
}

export function isPrivateOrInternalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // IPv4 literal check
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const parts = ipv4Match.slice(1).map((n) => parseInt(n, 10));
    if (parts.some((p) => p < 0 || p > 255)) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  // IPv6 loopback / ULA / link-local
  if (host.includes(':')) {
    if (host === '::1' || host === '::') return true;
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
      return true;
    }
    if (host.startsWith('::ffff:')) {
      return isPrivateOrInternalHostname(host.slice(7));
    }
  }

  return false;
}

/**
 * Validates external URL input (for "Link ilə daxil et") and internal /api/assets/ URLs.
 * Blocks dangerous schemes (javascript:, data:, file:) and internal/loopback/private network hosts.
 */
export function validateMediaLinkUrl(
  rawUrl: string,
  allowInternalAssetPath = false
): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Media linki (URL) daxil edilməlidir' };
  }

  if (allowInternalAssetPath && trimmed.startsWith('/api/assets/')) {
    if (!/^\/api\/assets\/[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(trimmed)) {
      return { ok: false, error: 'Etibarsız daxili media yolu' };
    }
    return { ok: true, normalizedUrl: trimmed };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Etibarlı URL ünvanı daxil edin (məs. https://example.com/banner.webp)',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      error: 'Yalnız http:// və ya https:// keçidlərinə icazə verilir',
    };
  }

  if (isPrivateOrInternalHostname(parsed.hostname)) {
    return {
      ok: false,
      error: 'Daxili şəbəkə və ya localhost ünvanlarına icazə verilmir',
    };
  }

  return { ok: true, normalizedUrl: parsed.toString() };
}

export function isPreviewableImageUrl(
  url: string | null | undefined,
  mimeType?: string | null
): boolean {
  if (!url) return false;
  if (mimeType && mimeType.startsWith('image/')) return true;
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  if (url.startsWith('/api/assets/') && !clean.endsWith('.pdf') && !clean.endsWith('.woff2')) {
    return mimeType ? mimeType.startsWith('image/') : true;
  }
  return /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(clean);
}

export function formatMediaBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '';
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractFileNameFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const seg = u.pathname.split('/').filter(Boolean).pop();
    if (seg) return decodeURIComponent(seg).slice(0, 120);
    return u.hostname;
  } catch {
    return rawUrl.slice(0, 120);
  }
}
