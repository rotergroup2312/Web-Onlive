import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);
const SCRYPT_KEY_LENGTH = 64;
const HASH_PREFIX = 'scrypt';

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, SCRYPT_KEY_LENGTH)) as Buffer;
  return `${HASH_PREFIX}:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== HASH_PREFIX) return false;

  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derived = (await scryptAsync(password, salt, SCRYPT_KEY_LENGTH)) as Buffer;
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function parseBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') return null;
  const match = /^Bearer\s+([A-Za-z0-9\-._~+/]+=*)$/i.exec(authorizationHeader.trim());
  return match ? match[1] : null;
}

export const SESSION_COOKIE_NAME = 'wo_session';

export function parseCookieValue(
  cookieHeader: string | undefined,
  name: string
): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      try {
        const val = decodeURIComponent(part.slice(eq + 1).trim());
        return val.length > 0 ? val : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function parseRequestSessionTokens(headers: {
  authorization?: string;
  cookie?: string;
}): string[] {
  const tokens: string[] = [];
  const bearer = parseBearerToken(headers.authorization);
  const cookie = parseCookieValue(headers.cookie, SESSION_COOKIE_NAME);
  if (bearer) tokens.push(bearer);
  if (cookie && cookie !== bearer) tokens.push(cookie);
  return tokens;
}

export function parseRequestSessionToken(headers: {
  authorization?: string;
  cookie?: string;
}): string | null {
  return parseRequestSessionTokens(headers)[0] ?? null;
}

export function buildSessionCookieHeader(
  token: string,
  options: { secure: boolean; maxAgeSeconds?: number }
): string {
  const maxAge = options.maxAgeSeconds ?? 7 * 24 * 60 * 60;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    options.secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (options.secure) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(options: { secure: boolean }): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    options.secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (options.secure) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  return parts.join('; ');
}
