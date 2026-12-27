import { Router } from 'express';
import {
  HttpApiError,
  createRateLimiter,
  csrfProtection,
} from '../security/middleware';
import { parseBearerToken } from '../security/authCrypto';
import {
  getAuthStatus,
  getSessionUser,
  loginUserAccount,
  registerUserAccount,
  revokeSessionToken,
} from '../services/authService';

export function createAuthRouter(): Router {
  const router = Router();
  const loginLimiter = createRateLimiter(20, 60_000);
  const registerLimiter = createRateLimiter(10, 60_000);

  router.get('/auth/status', async (_req, res, next) => {
    try {
      const status = await getAuthStatus();
      res.json(status);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/auth/register',
    csrfProtection,
    registerLimiter,
    async (req, res, next) => {
      try {
        const result = await registerUserAccount(req.body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post('/auth/login', csrfProtection, loginLimiter, async (req, res, next) => {
    try {
      const result = await loginUserAccount(req.body);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/me', async (req, res, next) => {
    try {
      const token = parseBearerToken(req.header('authorization'));
      const session = await getSessionUser(token);
      if (!session) {
        throw new HttpApiError(
          401,
          'UNAUTHORIZED',
          'Sessiya etibarsızdır və ya vaxtı bitib. Yenidən daxil olun.'
        );
      }
      res.json(session);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout', csrfProtection, async (req, res, next) => {
    try {
      const token = parseBearerToken(req.header('authorization'));
      await revokeSessionToken(token);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
