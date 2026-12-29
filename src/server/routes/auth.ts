import { Router } from 'express';
import { z } from 'zod';
import {
  HttpApiError,
  createRateLimiter,
  csrfProtection,
} from '../security/middleware';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  hashPassword,
  parseRequestSessionTokens,
  verifyPassword,
} from '../security/authCrypto';
import { prisma } from '../db/prisma';
import {
  bootstrapInitialAdmin,
  completeTwoFactorLogin,
  getAuthStatus,
  getSessionUser,
  loginUserAccount,
  revokeSessionToken,
} from '../services/authService';
import {
  getAuthSession,
  requireAuthSession,
  resolveAuthSessionContext,
} from '../services/saasPermissionService';
import {
  disableTwoFactor,
  enableTwoFactor,
  getTwoFactorStatus,
  regenerateRecoveryCodes,
  setupTwoFactor,
} from '../services/twoFactorService';
import { extractRequestMeta, writeAuditLog } from '../services/auditService';

export function createAuthRouter(): Router {
  const router = Router();
  const loginLimiter = createRateLimiter(20, 60_000);
  const bootstrapLimiter = createRateLimiter(10, 60_000);
  const twoFactorLimiter = createRateLimiter(15, 60_000);

  router.get('/auth/status', async (_req, res, next) => {
    try {
      const status = await getAuthStatus();
      res.json(status);
    } catch (err) {
      next(err);
    }
  });

  router.use('/auth', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Cookie, Authorization');
    next();
  });

  function isSecureRequest(req: import('express').Request): boolean {
    const xfProto = req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
    if (xfProto === 'https') return true;
    if (req.secure) return true;
    const origin = req.header('origin');
    if (origin && origin.startsWith('https://')) return true;
    const referer = req.header('referer');
    if (referer && referer.startsWith('https://')) return true;
    return false;
  }

  router.post(
    '/auth/bootstrap',
    csrfProtection,
    bootstrapLimiter,
    async (req, res, next) => {
      try {
        const result = await bootstrapInitialAdmin(req.body);
        res.setHeader(
          'Set-Cookie',
          buildSessionCookieHeader(result.token, { secure: isSecureRequest(req) })
        );
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post('/auth/login', csrfProtection, loginLimiter, async (req, res, next) => {
    try {
      const result = await loginUserAccount(req.body);
      if ('token' in result && result.token) {
        res.setHeader(
          'Set-Cookie',
          buildSessionCookieHeader(result.token, { secure: isSecureRequest(req) })
        );
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/auth/2fa/verify',
    csrfProtection,
    twoFactorLimiter,
    async (req, res, next) => {
      try {
        const input = z
          .object({
            challengeToken: z.string().min(10),
            code: z.string().trim().min(4).max(32),
          })
          .parse(req.body);
        const result = await completeTwoFactorLogin(input);
        res.setHeader(
          'Set-Cookie',
          buildSessionCookieHeader(result.token, { secure: isSecureRequest(req) })
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/auth/me', async (req, res, next) => {
    try {
      const candidateTokens = parseRequestSessionTokens({
        authorization: req.header('authorization'),
        cookie: req.header('cookie'),
      });
      let token: string | null = null;
      let session: Awaited<ReturnType<typeof getSessionUser>> = null;
      for (const candidate of candidateTokens) {
        const found = await getSessionUser(candidate);
        if (found) {
          token = candidate;
          session = found;
          break;
        }
      }
      if (!session || !token) {
        throw new HttpApiError(
          401,
          'UNAUTHORIZED',
          'Sessiya etibarsızdır və ya vaxtı bitib. Yenidən daxil olun.'
        );
      }

      // Enrich with dynamic SaaS RBAC & subscription summary when running on SQLite
      const saasCtx =
        session.databaseDriver === 'sqlite'
          ? await resolveAuthSessionContext(token).catch(() => null)
          : null;

      res.json({
        ...session,
        token,
        ...(saasCtx
          ? {
              tenantId: saasCtx.tenantId,
              tenantName: saasCtx.tenantName,
              tenantRoleId: saasCtx.tenantRoleId,
              tenantRoleName: saasCtx.tenantRoleName,
              permissionsVersion: saasCtx.permissionsVersion,
              twoFactorEnabled: saasCtx.twoFactorEnabled,
              effectivePermissions: saasCtx.effectivePermissions,
              deniedOverrideCodes: saasCtx.deniedOverrideCodes,
              subscription: saasCtx.subscription,
            }
          : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout', csrfProtection, async (req, res, next) => {
    try {
      const candidateTokens = parseRequestSessionTokens({
        authorization: req.header('authorization'),
        cookie: req.header('cookie'),
      });
      for (const candidate of candidateTokens) {
        await revokeSessionToken(candidate);
      }
      res.setHeader(
        'Set-Cookie',
        buildClearSessionCookieHeader({ secure: isSecureRequest(req) })
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/auth/change-password',
    csrfProtection,
    requireAuthSession,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const input = z
          .object({
            currentPassword: z.string().min(1),
            newPassword: z.string().min(8, 'Yeni şifrə ən azı 8 simvol olmalıdır.').max(128),
          })
          .parse(req.body);

        const user = await prisma.userAccount.findUnique({ where: { id: actor.userId } });
        if (!user) throw new HttpApiError(404, 'USER_NOT_FOUND', 'İstifadəçi tapılmadı.');

        const ok = await verifyPassword(input.currentPassword, user.passwordHash);
        if (!ok) {
          throw new HttpApiError(401, 'INVALID_PASSWORD', 'Cari şifrə yanlışdır.');
        }

        const passwordHash = await hashPassword(input.newPassword);
        await prisma.$transaction(async (tx) => {
          await tx.userAccount.update({
            where: { id: actor.userId },
            data: { passwordHash },
          });
          // Revoke other sessions on password change
          await tx.authSession.updateMany({
            where: {
              userId: actor.userId,
              id: { not: actor.sessionId },
              revokedAt: null,
            },
            data: { revokedAt: new Date() },
          });
        });

        await writeAuditLog({
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'AUTH_PASSWORD_CHANGED',
          entityType: 'UserAccount',
          entityId: actor.userId,
          ipAddress,
        });

        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Active Sessions ---
  router.get('/auth/sessions', requireAuthSession, async (req, res, next) => {
    try {
      const actor = getAuthSession(req);
      const sessions = await prisma.authSession.findMany({
        where: {
          userId: actor.userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          twoFactorVerified: true,
          ipAddress: true,
          userAgent: true,
          expiresAt: true,
          createdAt: true,
        },
      });
      res.json({
        items: sessions.map((s) => ({
          ...s,
          isCurrent: s.id === actor.sessionId,
          expiresAt: s.expiresAt.toISOString(),
          createdAt: s.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete(
    '/auth/sessions/:sessionId',
    csrfProtection,
    requireAuthSession,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const existing = await prisma.authSession.findFirst({
          where: { id: req.params.sessionId, userId: actor.userId },
        });
        if (!existing) {
          throw new HttpApiError(404, 'SESSION_NOT_FOUND', 'Sessiya tapılmadı.');
        }
        await prisma.authSession.update({
          where: { id: existing.id },
          data: { revokedAt: new Date() },
        });
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Optional TOTP 2FA Management ---
  router.get('/auth/2fa/status', requireAuthSession, async (req, res, next) => {
    try {
      const actor = getAuthSession(req);
      const status = await getTwoFactorStatus(actor.userId);
      res.json(status);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/auth/2fa/setup',
    csrfProtection,
    twoFactorLimiter,
    requireAuthSession,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const data = await setupTwoFactor(actor.userId, actor.email);
        res.json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/auth/2fa/enable',
    csrfProtection,
    twoFactorLimiter,
    requireAuthSession,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const { code } = z.object({ code: z.string().trim().min(6).max(12) }).parse(req.body);
        const result = await enableTwoFactor({
          userId: actor.userId,
          tenantId: actor.tenantId,
          actorName: actor.fullName,
          actorRole: actor.role,
          code,
          ipAddress,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/auth/2fa/disable',
    csrfProtection,
    twoFactorLimiter,
    requireAuthSession,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const input = z
          .object({
            password: z.string().min(1),
            code: z.string().trim().min(4).max(32),
          })
          .parse(req.body);
        const result = await disableTwoFactor({
          userId: actor.userId,
          tenantId: actor.tenantId,
          actorName: actor.fullName,
          actorRole: actor.role,
          password: input.password,
          code: input.code,
          ipAddress,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/auth/2fa/recovery-codes/regenerate',
    csrfProtection,
    twoFactorLimiter,
    requireAuthSession,
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const { ipAddress } = extractRequestMeta(req);
        const { password } = z.object({ password: z.string().min(1) }).parse(req.body);
        const result = await regenerateRecoveryCodes({
          userId: actor.userId,
          tenantId: actor.tenantId,
          actorName: actor.fullName,
          actorRole: actor.role,
          password,
          ipAddress,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
