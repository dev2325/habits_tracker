import { Router, type RequestHandler } from 'express';
import { AppError } from '../types/index.js';

/**
 * Регистрация и вход выполняются клиентом через Supabase Auth SDK.
 * Бэкенд отдаёт только профиль текущего пользователя (из public.profiles под RLS).
 */
export function createAuthRouter(requireAuth: RequestHandler): Router {
  const router = Router();

  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      const profile = await req.repo!.getProfile();
      if (!profile) {
        throw new AppError(401, 'Пользователь не найден', 'USER_NOT_FOUND');
      }
      res.json({ user: profile });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
