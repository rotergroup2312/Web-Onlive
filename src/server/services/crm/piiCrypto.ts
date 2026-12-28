import crypto from 'node:crypto';

const CIPHER_VERSION = 'pii1';
const IV_BYTES = 12;

let cachedDevEncKey: Buffer | null = null;
let cachedDevHmacKey: Buffer | null = null;
let runtimeEncKeyOverride: string | null = null;
let runtimeHmacKeyOverride: string | null = null;

export function setCrmRuntimeKeyOverrides(overrides: {
  encryptionKey?: string | null;
  hmacKey?: string | null;
}): void {
  if (overrides.encryptionKey !== undefined) {
    const trimmed = overrides.encryptionKey?.trim() || '';
    runtimeEncKeyOverride = trimmed.length >= 16 ? trimmed : null;
  }
  if (overrides.hmacKey !== undefined) {
    const trimmed = overrides.hmacKey?.trim() || '';
    runtimeHmacKeyOverride = trimmed.length >= 16 ? trimmed : null;
  }
}

export function getCrmKeySourceInfo(): {
  encryptionSource: 'admin_panel' | 'env' | 'dev_fallback';
  hmacSource: 'admin_panel' | 'env' | 'dev_fallback';
} {
  const encEnv =
    process.env.CRM_PII_KEY?.trim() ||
    process.env.PLATFORM_SECRETS_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim();
  const hmacEnv =
    process.env.CRM_PII_HMAC_KEY?.trim() ||
    process.env.CRM_PII_KEY?.trim() ||
    process.env.PLATFORM_SECRETS_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim();

  return {
    encryptionSource: runtimeEncKeyOverride
      ? 'admin_panel'
      : encEnv && encEnv.length >= 16
        ? 'env'
        : 'dev_fallback',
    hmacSource: runtimeHmacKeyOverride
      ? 'admin_panel'
      : runtimeEncKeyOverride
        ? 'admin_panel'
        : hmacEnv && hmacEnv.length >= 16
          ? 'env'
          : 'dev_fallback',
  };
}

export function selfTestCrmKey(
  kind: 'enc' | 'hmac',
  candidateKey: string
): { ok: boolean; message: string } {
  const trimmed = candidateKey.trim();
  if (trimmed.length < 16) {
    return {
      ok: false,
      message: 'Açar minimum 16 simvol uzunluğunda olmalıdır (32+ simvol tövsiyə olunur).',
    };
  }
  try {
    if (kind === 'enc') {
      const derived = crypto.createHash('sha256').update(`crm-enc:${trimmed}`, 'utf8').digest();
      const iv = crypto.randomBytes(IV_BYTES);
      const sample = 'crm-pii-selftest:+994501234567';
      const cipher = crypto.createCipheriv('aes-256-gcm', derived, iv);
      const enc = Buffer.concat([cipher.update(sample, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      const decipher = crypto.createDecipheriv('aes-256-gcm', derived, iv);
      decipher.setAuthTag(tag);
      const dec = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
      if (dec !== sample) {
        return { ok: false, message: 'AES-256-GCM şifrələmə yoxlaması uyğun gəlmədi.' };
      }
      return {
        ok: true,
        message: 'CRM_PII_KEY etibarlıdır (AES-256-GCM şifrələmə/deşifrələmə testi uğurludur).',
      };
    }

    const derived = crypto.createHash('sha256').update(`crm-hmac:${trimmed}`, 'utf8').digest();
    const h1 = crypto.createHmac('sha256', derived).update('crm-selftest:phone', 'utf8').digest('hex');
    const h2 = crypto.createHmac('sha256', derived).update('crm-selftest:phone', 'utf8').digest('hex');
    if (h1.length !== 64 || h1 !== h2) {
      return { ok: false, message: 'HMAC-SHA256 yoxlaması uğursuz oldu.' };
    }
    return {
      ok: true,
      message: 'CRM_PII_HMAC_KEY etibarlıdır (HMAC-SHA256 blind-index testi uğurludur).',
    };
  } catch {
    return { ok: false, message: 'Açarın kriptoqrafik testi zamanı xəta baş verdi.' };
  }
}

function resolveEncryptionKey(): Buffer {
  const raw =
    runtimeEncKeyOverride ||
    process.env.CRM_PII_KEY?.trim() ||
    process.env.PLATFORM_SECRETS_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim();
  if (raw && raw.length >= 16) {
    return crypto.createHash('sha256').update(`crm-enc:${raw}`, 'utf8').digest();
  }
  if (!cachedDevEncKey) {
    // Deterministic dev-only fallback scoped to workspace so restarts keep local dev readable
    // Never rely on this in production: always set CRM_PII_KEY via Admin Panel or .env
    cachedDevEncKey = crypto
      .createHash('sha256')
      .update('web-onlive-local-dev-crm-enc-key-v1', 'utf8')
      .digest();
  }
  return cachedDevEncKey;
}

function resolveHmacKey(): Buffer {
  const raw =
    runtimeHmacKeyOverride ||
    process.env.CRM_PII_HMAC_KEY?.trim() ||
    runtimeEncKeyOverride ||
    process.env.CRM_PII_KEY?.trim() ||
    process.env.PLATFORM_SECRETS_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim();
  if (raw && raw.length >= 16) {
    return crypto.createHash('sha256').update(`crm-hmac:${raw}`, 'utf8').digest();
  }
  if (!cachedDevHmacKey) {
    cachedDevHmacKey = crypto
      .createHash('sha256')
      .update('web-onlive-local-dev-crm-hmac-key-v1', 'utf8')
      .digest();
  }
  return cachedDevHmacKey;
}

export function normalizePhone(raw: string | null | undefined): string {
  if (!raw) return '';
  const stripped = String(raw).trim();
  if (!stripped) return '';
  const hasPlus = stripped.startsWith('+');
  let digits = stripped.replace(/\D/g, '');
  if (!digits) return '';
  // Normalize common Azerbaijani local mobile formats (050xxxxxxx -> 99450xxxxxxx)
  if (!hasPlus && digits.length === 10 && digits.startsWith('0')) {
    digits = `994${digits.slice(1)}`;
  } else if (!hasPlus && digits.length === 9 && /^(50|51|55|70|77|99|10|12)/.test(digits)) {
    digits = `994${digits}`;
  }
  return `+${digits}`;
}

export function normalizeEmail(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw).trim().toLowerCase();
}

export function maskPhone(normalizedOrRaw: string | null | undefined): string {
  const normalized = normalizePhone(normalizedOrRaw);
  if (!normalized) return '';
  const digits = normalized.replace(/\D/g, '');
  if (digits.length <= 4) return `***${digits}`;
  const last2 = digits.slice(-2);
  if (digits.startsWith('994') && digits.length >= 12) {
    return `+994 ** *** ** ${last2}`;
  }
  const prefix = digits.slice(0, Math.min(3, digits.length - 4));
  return `+${prefix} *** ** ${last2}`;
}

export function maskEmail(raw: string | null | undefined): string {
  const email = normalizeEmail(raw);
  if (!email) return '';
  const atIdx = email.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = email.slice(0, atIdx);
  const domain = email.slice(atIdx + 1);
  const visibleLocal = local.length <= 2 ? `${local[0]}*` : `${local.slice(0, 2)}***`;
  const dotIdx = domain.lastIndexOf('.');
  if (dotIdx <= 1) {
    return `${visibleLocal}@***`;
  }
  const host = domain.slice(0, dotIdx);
  const tld = domain.slice(dotIdx);
  return `${visibleLocal}@${host[0]}***${tld}`;
}

export function encryptPii(plaintext: string | null | undefined): string | null {
  if (!plaintext || !plaintext.trim()) return null;
  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext.trim(), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${CIPHER_VERSION}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptPii(payload: string | null | undefined): string | null {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== CIPHER_VERSION) {
    return null;
  }
  try {
    const key = resolveEncryptionKey();
    const iv = Buffer.from(parts[1], 'base64');
    const authTag = Buffer.from(parts[2], 'base64');
    const ciphertext = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function computeBlindIndex(
  tenantId: string,
  kind: 'phone' | 'email',
  rawValue: string | null | undefined
): string | null {
  const normalized = kind === 'phone' ? normalizePhone(rawValue) : normalizeEmail(rawValue);
  if (!normalized) return null;
  const key = resolveHmacKey();
  return crypto
    .createHmac('sha256', key)
    .update(`${tenantId}:${kind}:${normalized}`, 'utf8')
    .digest('hex');
}

export function buildCustomerPiiFields(
  tenantId: string,
  input: { phone?: string | null; email?: string | null }
) {
  const phoneNorm = input.phone !== undefined ? normalizePhone(input.phone) : undefined;
  const emailNorm = input.email !== undefined ? normalizeEmail(input.email) : undefined;

  return {
    phoneNorm,
    emailNorm,
    phoneFields:
      phoneNorm !== undefined
        ? {
            phoneEncrypted: phoneNorm ? encryptPii(phoneNorm) : null,
            phoneMasked: phoneNorm ? maskPhone(phoneNorm) : '',
            phoneBlindIndex: phoneNorm ? computeBlindIndex(tenantId, 'phone', phoneNorm) : null,
          }
        : undefined,
    emailFields:
      emailNorm !== undefined
        ? {
            emailEncrypted: emailNorm ? encryptPii(emailNorm) : null,
            emailMasked: emailNorm ? maskEmail(emailNorm) : '',
            emailBlindIndex: emailNorm ? computeBlindIndex(tenantId, 'email', emailNorm) : null,
          }
        : undefined,
  };
}
