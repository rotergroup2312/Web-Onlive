import crypto from 'node:crypto';

const CIPHER_PREFIX = 'v1';
const IV_LENGTH_BYTES = 12;

let ephemeralKey: Buffer | null = null;

function resolveVaultKey(): { key: Buffer; persistent: boolean } {
  const raw = process.env.PLATFORM_SECRETS_KEY?.trim();
  if (raw && raw.length >= 16) {
    return {
      key: crypto.createHash('sha256').update(raw, 'utf8').digest(),
      persistent: true,
    };
  }
  if (!ephemeralKey) {
    ephemeralKey = crypto.randomBytes(32);
  }
  return {
    key: ephemeralKey,
    persistent: false,
  };
}

export function isPersistentVaultKeyConfigured(): boolean {
  const raw = process.env.PLATFORM_SECRETS_KEY?.trim();
  return Boolean(raw && raw.length >= 16);
}

export function encryptSecret(plaintext: string): string {
  const { key } = resolveVaultKey();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${CIPHER_PREFIX}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string | null | undefined): string | null {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== CIPHER_PREFIX) {
    return null;
  }
  try {
    const { key } = resolveVaultKey();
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

export function buildSecretHint(secret: string | null | undefined): string | null {
  if (!secret) return null;
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 4) {
    return '••••';
  }
  const suffix = trimmed.slice(-4);
  return `••••${suffix}`;
}
