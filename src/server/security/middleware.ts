import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { ZipSecurityError } from './zipGuard';
import {
  IncompatiblePlatformVersionError,
  UnsupportedFormatVersionError,
} from '../../lib/package-schema/migrations';

export interface TenantRequestContext {
  tenantId: string;
  websiteId: string;
  actorName: string;
  actorRole: string;
  tenantName?: string;
  websiteName?: string;
  categoryId?: string;
  subCategoryId?: string;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_WRITE_ROLES = new Set(['SuperAdmin', 'Admin', 'Manager']);
const ALLOWED_READ_ROLES = new Set([
  'SuperAdmin',
  'Admin',
  'Manager',
  'Employee',
  'User',
]);

function normalizeIdHeader(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.trim().slice(0, 120);
  if (!cleaned || !/^[a-zA-Z0-9._-]+$/.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

function decodeHeaderSafe(val: string | undefined, fallback?: string): string | undefined {
  if (!val) return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  try {
    return decodeURIComponent(trimmed).slice(0, 160);
  } catch {
    return trimmed.slice(0, 160);
  }
}

export function extractTenantContext(req: Request): TenantRequestContext {
  const tenantId = normalizeIdHeader(
    req.header('x-tenant-id'),
    'org-baku-elektronika'
  );
  const websiteId = normalizeIdHeader(
    req.header('x-website-id'),
    'site-baku-main'
  );
  const actorName = (
    decodeHeaderSafe(req.header('x-actor-name'), 'Elvin Məmmədov') ||
    'Elvin Məmmədov'
  ).slice(0, 120);
  const rawRole = (req.header('x-actor-role') || 'SuperAdmin').trim();
  const actorRole = ALLOWED_READ_ROLES.has(rawRole) ? rawRole : 'User';

  return {
    tenantId,
    websiteId,
    actorName,
    actorRole,
    tenantName: decodeHeaderSafe(req.header('x-tenant-name')),
    websiteName: decodeHeaderSafe(req.header('x-website-name')),
    categoryId: req.header('x-category-id')?.trim().slice(0, 120),
    subCategoryId: req.header('x-subcategory-id')?.trim().slice(0, 120),
  };
}

export function requireRolePermission(mode: 'read' | 'write') {
  return (req: Request, res: Response, next: NextFunction) => {
    const ctx = extractTenantContext(req);
    if (mode === 'write' && !ALLOWED_WRITE_ROLES.has(ctx.actorRole)) {
      res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Bu əməliyyat üçün SuperAdmin, Admin və ya Manager rolu tələb olunur.',
      });
      return;
    }
    (req as Request & { tenantContext?: TenantRequestContext }).tenantContext = ctx;
    next();
  };
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  const ctx = extractTenantContext(req);
  if (ctx.actorRole !== 'SuperAdmin') {
    res.status(403).json({
      error: 'FORBIDDEN',
      message: 'Bu bölməyə yalnız SuperAdmin roluna malik istifadəçilər daxil ola bilər.',
    });
    return;
  }
  (req as Request & { tenantContext?: TenantRequestContext }).tenantContext = ctx;
  next();
}

export function getTenantContext(req: Request): TenantRequestContext {
  const attached = (req as Request & { tenantContext?: TenantRequestContext })
    .tenantContext;
  return attached ?? extractTenantContext(req);
}

/**
 * CSRF protection for mutating API routes:
 * - Verifies Origin/Referer matches Host when present
 * - Requires custom X-Requested-With header (browsers block cross-site custom headers without CORS preflight)
 */
export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const origin = req.header('origin');
  const rawForwardedHost = req.header('x-forwarded-host');
  const forwardedHost = rawForwardedHost?.split(',')[0]?.trim();
  const host = req.header('host');
  const allowedHosts = new Set([host, forwardedHost].filter(Boolean));
  if (origin && allowedHosts.size > 0) {
    try {
      const originHost = new URL(origin).host;
      if (!allowedHosts.has(originHost)) {
        res.status(403).json({
          error: 'CSRF_ORIGIN_MISMATCH',
          message: 'Cross-origin mutasiya sorğusu bloklandı.',
        });
        return;
      }
    } catch {
      res.status(403).json({
        error: 'CSRF_INVALID_ORIGIN',
        message: 'Etibarsız Origin başlığı.',
      });
      return;
    }
  }

  const xRequestedWith = req.header('x-requested-with');
  if (!xRequestedWith) {
    res.status(403).json({
      error: 'CSRF_HEADER_REQUIRED',
      message: 'Təhlükəsizlik başlığı (X-Requested-With) tələb olunur.',
    });
    return;
  }

  next();
}

interface RateBucket {
  timestamps: number[];
}

const rateBuckets = new Map<string, RateBucket>();

export function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const tenantId = req.header('x-tenant-id') || 'default';
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${tenantId}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < windowMs);

    if (bucket.timestamps.length >= maxRequests) {
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: 'Çox sayda sorğu göndərildi. Zəhmət olmasa bir neçə saniyə gözləyin.',
      });
      return;
    }

    bucket.timestamps.push(now);
    rateBuckets.set(key, bucket);
    next();
  };
}

export class HttpApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function sanitizedErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof HttpApiError) {
    res.status(err.status).json({
      error: err.code,
      message: err.message,
    });
    return;
  }

  if (err instanceof ZipSecurityError) {
    res.status(400).json({
      error: err.code,
      message: err.message,
    });
    return;
  }

  if (err instanceof IncompatiblePlatformVersionError) {
    res.status(422).json({
      error: 'INCOMPATIBLE_PLATFORM_VERSION',
      message: err.message,
    });
    return;
  }

  if (err instanceof UnsupportedFormatVersionError) {
    res.status(422).json({
      error: 'UNSUPPORTED_FORMAT_VERSION',
      message: err.message,
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(422).json({
      error: 'SCHEMA_VALIDATION_FAILED',
      message: 'Paket məlumat strukturu şema tələblərinə uyğun deyil.',
      issues: err.issues.slice(0, 8).map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
    return;
  }

  if (err instanceof Error) {
    // Do not leak stack traces or internal file system paths
    const safeMsg =
      err.message.includes('SQLITE') ||
      err.message.includes('prisma') ||
      err.message.includes('/app/')
        ? 'Daxili verilənlər bazası və ya server xətası baş verdi.'
        : err.message;
    res.status(400).json({
      error: 'PACKAGE_OPERATION_FAILED',
      message: safeMsg,
    });
    return;
  }

  res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: 'Gözlənilməz server xətası baş verdi.',
  });
}
