import { Router } from 'express';
import { csrfProtection, HttpApiError } from '../security/middleware';
import {
  getAuthSession,
  requireAuthSession,
} from '../services/saasPermissionService';
import {
  listNotificationsForUser,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notificationService';

export function createNotificationsRouter(): Router {
  const router = Router();

  router.use('/notifications', requireAuthSession);

  router.get('/notifications', async (req, res, next) => {
    try {
      const actor = getAuthSession(req);
      const result = await listNotificationsForUser({
        userId: actor.userId,
        tenantId: actor.tenantId,
        role: actor.role,
        unreadOnly: req.query.unreadOnly === 'true',
        limit: Number(req.query.limit) || 50,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/notifications/:id/read', csrfProtection, async (req, res, next) => {
    try {
      const actor = getAuthSession(req);
      const ok = await markNotificationRead({
        notificationId: req.params.id,
        userId: actor.userId,
        tenantId: actor.tenantId,
        role: actor.role,
      });
      if (!ok) {
        throw new HttpApiError(404, 'NOTIFICATION_NOT_FOUND', 'Bildiriş tapılmadı.');
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/notifications/read-all', csrfProtection, async (req, res, next) => {
    try {
      const actor = getAuthSession(req);
      const updatedCount = await markAllNotificationsRead({
        userId: actor.userId,
        tenantId: actor.tenantId,
        role: actor.role,
      });
      res.json({ ok: true, updatedCount });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
