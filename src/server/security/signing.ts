import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
  type KeyObject,
} from 'node:crypto';
import type {
  PackageManifest,
  PackageSignature,
  SignatureStatus,
} from '../../lib/package-schema/types';

interface KeyPairBundle {
  keyId: string;
  privateKey: KeyObject;
  publicKey: KeyObject;
  publicKeyPem: string;
}

let cachedBundle: KeyPairBundle | null = null;

function decodeEnvPem(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes('-----BEGIN ')) {
    return trimmed.replace(/\\n/g, '\n');
  }
  return Buffer.from(trimmed, 'base64').toString('utf8');
}

function getKeyPairBundle(): KeyPairBundle {
  if (cachedBundle) return cachedBundle;

  const envPriv = process.env.PACKAGE_SIGNING_PRIVATE_KEY;
  const envPub = process.env.PACKAGE_SIGNING_PUBLIC_KEY;

  if (envPriv && envPub) {
    const privateKey = createPrivateKey(decodeEnvPem(envPriv));
    const publicKeyPem = decodeEnvPem(envPub);
    const publicKey = createPublicKey(publicKeyPem);
    const keyId = `env-${createHash('sha256').update(publicKeyPem).digest('hex').slice(0, 12)}`;
    cachedBundle = { keyId, privateKey, publicKey, publicKeyPem };
    return cachedBundle;
  }

  // Runtime ephemeral Ed25519 keypair fallback for local/sandbox operation (never hardcoded secrets)
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey
    .export({ type: 'spki', format: 'pem' })
    .toString();
  const keyId = `webonlive-${createHash('sha256').update(publicKeyPem).digest('hex').slice(0, 12)}`;
  cachedBundle = { keyId, privateKey, publicKey, publicKeyPem };
  return cachedBundle;
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[k] = sortJsonValue((value as Record<string, unknown>)[k]);
    }
    return sorted;
  }
  return value;
}

export function buildCanonicalManifestBytes(
  manifest: Omit<PackageManifest, 'signature'>
): Buffer {
  const clone: Record<string, unknown> = { ...manifest };
  delete clone.signature;
  const canonical = JSON.stringify(sortJsonValue(clone));
  return Buffer.from(canonical, 'utf8');
}

export function signManifest(
  manifest: Omit<PackageManifest, 'signature'>
): PackageSignature {
  const { keyId, privateKey } = getKeyPairBundle();
  const payload = buildCanonicalManifestBytes(manifest);
  const sig = sign(null, payload, privateKey).toString('base64');
  return {
    algorithm: 'ed25519',
    keyId,
    value: sig,
  };
}

export interface SignatureVerificationResult {
  status: SignatureStatus;
  keyId?: string;
  message: string;
}

export function verifyManifestSignature(
  manifest: PackageManifest,
  trustedPublicKeyPem?: string
): SignatureVerificationResult {
  const isMarketplace = manifest.sourceKind === 'marketplace';

  if (!manifest.signature) {
    if (isMarketplace) {
      return {
        status: 'INVALID',
        message: 'Marketplace paketi üçün rəqəmsal Ed25519 imza məcburidir.',
      };
    }
    return {
      status: 'UNSIGNED',
      message:
        'Paket imzalanmayıb (şəxsi ehtiyat nüsxəsi kimi xəbərdarlıqla icazə verilir).',
    };
  }

  if (manifest.signature.algorithm !== 'ed25519') {
    return {
      status: 'INVALID',
      keyId: manifest.signature.keyId,
      message: `Dəstəklənməyən imza alqoritmi: ${manifest.signature.algorithm}`,
    };
  }

  const bundle = getKeyPairBundle();
  if (!trustedPublicKeyPem && manifest.signature.keyId !== bundle.keyId) {
    return {
      status: 'UNTRUSTED_KEY',
      keyId: manifest.signature.keyId,
      message: `Naməlum açar ID-si (${manifest.signature.keyId}) — imza etibarlı açar siyahısında deyil.`,
    };
  }

  try {
    const pubKey = trustedPublicKeyPem
      ? createPublicKey(trustedPublicKeyPem)
      : bundle.publicKey;
    const payload = buildCanonicalManifestBytes(manifest);
    const sigBuf = Buffer.from(manifest.signature.value, 'base64');
    const ok = verify(null, payload, pubKey, sigBuf);
    if (!ok) {
      return {
        status: 'INVALID',
        keyId: manifest.signature.keyId,
        message: 'Ed25519 imza doğrulaması uğursuz oldu — paket dəyişdirilmiş ola bilər.',
      };
    }
    return {
      status: 'VALID',
      keyId: manifest.signature.keyId,
      message: `Ed25519 rəqəmsal imza təsdiqləndi (${manifest.signature.keyId}).`,
    };
  } catch {
    return {
      status: 'INVALID',
      keyId: manifest.signature.keyId,
      message: 'İmza formatı etibarsızdır.',
    };
  }
}

export function getTrustedSigningInfo(): {
  keyId: string;
  algorithm: 'ed25519';
  publicKeyPem: string;
} {
  const bundle = getKeyPairBundle();
  return {
    keyId: bundle.keyId,
    algorithm: 'ed25519',
    publicKeyPem: bundle.publicKeyPem,
  };
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function hashTenantId(tenantId: string): string {
  return createHash('sha256').update(`weblive-tenant:${tenantId}`).digest('hex');
}
