import dns from 'node:dns/promises';
import net from 'node:net';

export function isPrivateOrLoopbackIp(ip: string): boolean {
  const normalized = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map((n) => parseInt(n, 10));
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
    const [a, b] = parts;
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(normalized)) {
    const lower = normalized.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fe80:')) return true; // link-local
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA fc00::/7
    if (lower.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

export async function validateExternalAssetUrl(rawUrl: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('Etibarsız media URL ünvanı');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`İcazə verilməyən protokol: ${url.protocol}`);
  }

  const host = url.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Daxili şəbəkə ünvanlarına (SSRF) icazə verilmir');
  }

  if (net.isIP(host)) {
    if (isPrivateOrLoopbackIp(host)) {
      throw new Error('Şəxsi və ya loopback IP ünvanlarına icazə verilmir');
    }
    return url;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Host DNS ünvanı tapılmadı');
  }
  for (const record of records) {
    if (isPrivateOrLoopbackIp(record.address)) {
      throw new Error('Domen daxili şəbəkə IP-sinə yönlənir (SSRF bloklandı)');
    }
  }

  return url;
}

export async function safeFetchExternalAsset(
  rawUrl: string,
  maxBytes = 5 * 1024 * 1024,
  timeoutMs = 8000
): Promise<{ buffer: Buffer; mimeType: string }> {
  let currentUrl = await validateExternalAssetUrl(rawUrl);

  for (let hop = 0; hop < 3; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) throw new Error('Boş yönləndirmə ünvanı');
        currentUrl = await validateExternalAssetUrl(
          new URL(location, currentUrl).toString()
        );
        continue;
      }

      if (!res.ok) {
        throw new Error(`Asset yüklənə bilmədi (HTTP ${res.status})`);
      }

      const contentLength = Number(res.headers.get('content-length') || 0);
      if (contentLength > maxBytes) {
        throw new Error('Uzaq fayl maksimum 5MB limitini aşır');
      }

      const arrBuf = await res.arrayBuffer();
      const buffer = Buffer.from(arrBuf);
      if (buffer.length > maxBytes) {
        throw new Error('Uzaq fayl maksimum 5MB limitini aşır');
      }

      const mimeType =
        (res.headers.get('content-type') || 'application/octet-stream')
          .split(';')[0]
          .trim()
          .toLowerCase();

      return { buffer, mimeType };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Həddindən artıq HTTP yönləndirməsi');
}
