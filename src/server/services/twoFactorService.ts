import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { HttpApiError } from '../security/middleware';
import { verifyPassword } from '../security/authCrypto';
import { decryptSecret, encryptSecret } from '../security/secretsVault';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from '../security/totp';
import { writeAuditLog } from './auditService';

const TOTP_ISSUER = 'Web Onlive';

export async function getTwoFactorStatus(userId: string) {
  await bootstrapDatabase();
  const [record, remainingRecoveryCount] = await Promise.all([
    prisma.userTwoFactor.findUnique({ where: { userId } }),
    prisma.twoFactorRecoveryCode.count({
      where: { userId, usedAt: null },
    }),
  ]);

  return {
    enabled: Boolean(record?.enabled),
    verifiedAt: record?.verifiedAt ? record.verifiedAt.toISOString() : null,
    remainingRecoveryCodes: record?.enabled ? remainingRecoveryCount : 0,
  };
}

export async function setupTwoFactor(userId: string, email: string) {
  await bootstrapDatabase();

  const existing = await prisma.userTwoFactor.findUnique({ where: { userId } });
  if (existing?.enabled) {
    throw new HttpApiError(
      400,
      'TWO_FACTOR_ALREADY_ENABLED',
      'İki mərhələli təsdiqləmə (2FA) artıq aktivdir.'
    );
  }

  const secret = generateTotpSecret();
  const encryptedSecret = encryptSecret(secret);

  await prisma.userTwoFactor.upsert({
    where: { userId },
    create: {
      userId,
      enabled: false,
      encryptedSecret,
    },
    update: {
      enabled: false,
      encryptedSecret,
      verifiedAt: null,
    },
  });

  return {
    secret,
    otpAuthUri: buildOtpAuthUri({
      issuer: TOTP_ISSUER,
      accountEmail: email,
      secret,
    }),
  };
}

export async function enableTwoFactor(input: {
  userId: string;
  tenantId: string | null;
  actorName: string;
  actorRole: string;
  code: string;
  ipAddress?: string | null;
}) {
  await bootstrapDatabase();
  const record = await prisma.userTwoFactor.findUnique({
    where: { userId: input.userId },
  });
  if (!record) {
    throw new HttpApiError(
      400,
      'TWO_FACTOR_NOT_INITIALIZED',
      'Əvvəlcə 2FA quraşdırma açarını yaradın.'
    );
  }
  if (record.enabled) {
    throw new HttpApiError(
      400,
      'TWO_FACTOR_ALREADY_ENABLED',
      '2FA artıq aktivləşdirilib.'
    );
  }

  const secret = decryptSecret(record.encryptedSecret);
  if (!secret || !verifyTotpCode(secret, input.code)) {
    throw new HttpApiError(
      400,
      'INVALID_TWO_FACTOR_CODE',
      'Təsdiq kodu yanlışdır və ya vaxtı bitib.'
    );
  }

  const recoveryCodes = generateRecoveryCodes(8);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.userTwoFactor.update({
      where: { userId: input.userId },
      data: { enabled: true, verifiedAt: now },
    });
    await tx.twoFactorRecoveryCode.deleteMany({
      where: { userId: input.userId },
    });
    await tx.twoFactorRecoveryCode.createMany({
      data: recoveryCodes.map((code) => ({
        userId: input.userId,
        codeHash: hashRecoveryCode(code),
      })),
    });
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: 'TWO_FACTOR_ENABLED',
    entityType: 'UserAccount',
    entityId: input.userId,
    after: { enabled: true },
    ipAddress: input.ipAddress,
  });

  return {
    enabled: true,
    verifiedAt: now.toISOString(),
    recoveryCodes,
  };
}

export async function verifyUserTwoFactorCode(
  userId: string,
  candidateCode: string
): Promise<{ ok: boolean; method?: 'totp' | 'recovery' }> {
  await bootstrapDatabase();
  const record = await prisma.userTwoFactor.findUnique({ where: { userId } });
  if (!record || !record.enabled) {
    return { ok: true };
  }

  const cleaned = candidateCode.trim();
  const secret = decryptSecret(record.encryptedSecret);
  if (secret && /^\d{6}$/.test(cleaned.replace(/\s+/g, ''))) {
    if (verifyTotpCode(secret, cleaned)) {
      return { ok: true, method: 'totp' };
    }
  }

  // Fallback: single-use recovery code check
  const codeHash = hashRecoveryCode(cleaned);
  const matched = await prisma.twoFactorRecoveryCode.findFirst({
    where: { userId, codeHash, usedAt: null },
  });
  if (matched) {
    await prisma.twoFactorRecoveryCode.update({
      where: { id: matched.id },
      data: { usedAt: new Date() },
    });
    return { ok: true, method: 'recovery' };
  }

  return { ok: false };
}

export async function disableTwoFactor(input: {
  userId: string;
  tenantId: string | null;
  actorName: string;
  actorRole: string;
  password: string;
  code: string;
  ipAddress?: string | null;
}) {
  await bootstrapDatabase();
  const user = await prisma.userAccount.findUnique({
    where: { id: input.userId },
    include: { twoFactor: true },
  });
  if (!user || !user.twoFactor?.enabled) {
    throw new HttpApiError(400, 'TWO_FACTOR_NOT_ENABLED', '2FA hazırda aktiv deyil.');
  }

  const passOk = await verifyPassword(input.password, user.passwordHash);
  if (!passOk) {
    throw new HttpApiError(401, 'INVALID_PASSWORD', 'Cari şifrə yanlışdır.');
  }

  const codeCheck = await verifyUserTwoFactorCode(input.userId, input.code);
  if (!codeCheck.ok) {
    throw new HttpApiError(
      400,
      'INVALID_TWO_FACTOR_CODE',
      '2FA kodu və ya bərpa kodu yanlışdır.'
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.userTwoFactor.delete({ where: { userId: input.userId } });
    await tx.twoFactorRecoveryCode.deleteMany({ where: { userId: input.userId } });
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: 'TWO_FACTOR_DISABLED',
    entityType: 'UserAccount',
    entityId: input.userId,
    before: { enabled: true },
    after: { enabled: false },
    ipAddress: input.ipAddress,
  });

  return { enabled: false };
}

export async function regenerateRecoveryCodes(input: {
  userId: string;
  tenantId: string | null;
  actorName: string;
  actorRole: string;
  password: string;
  ipAddress?: string | null;
}) {
  await bootstrapDatabase();
  const user = await prisma.userAccount.findUnique({
    where: { id: input.userId },
    include: { twoFactor: true },
  });
  if (!user || !user.twoFactor?.enabled) {
    throw new HttpApiError(400, 'TWO_FACTOR_NOT_ENABLED', '2FA hazırda aktiv deyil.');
  }

  const passOk = await verifyPassword(input.password, user.passwordHash);
  if (!passOk) {
    throw new HttpApiError(401, 'INVALID_PASSWORD', 'Cari şifrə yanlışdır.');
  }

  const recoveryCodes = generateRecoveryCodes(8);
  await prisma.$transaction(async (tx) => {
    await tx.twoFactorRecoveryCode.deleteMany({ where: { userId: input.userId } });
    await tx.twoFactorRecoveryCode.createMany({
      data: recoveryCodes.map((code) => ({
        userId: input.userId,
        codeHash: hashRecoveryCode(code),
      })),
    });
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: 'TWO_FACTOR_RECOVERY_REGENERATED',
    entityType: 'UserAccount',
    entityId: input.userId,
    ipAddress: input.ipAddress,
  });

  return { recoveryCodes };
}
