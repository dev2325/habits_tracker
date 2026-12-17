import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { AppError } from '../types/index.js';

const updateAvatarSchema = z.object({
  avatarUrl: z
    .string()
    .trim()
    .max(2048, 'URL аватара слишком длинный')
    .refine(
      (val) => {
        try {
          const parsed = new URL(val);
          return parsed.protocol === 'https:' || parsed.protocol === 'http:';
        } catch {
          return false;
        }
      },
      { message: 'Некорректный URL аватара' },
    )
    .nullable(),
});

/**
 * Регистрация и вход выполняются клиентом через Supabase Auth SDK.
 * Бэкенд отдаёт и обновляет профиль текущего пользователя (из public.profiles под RLS).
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

  router.patch('/avatar', requireAuth, async (req, res, next) => {
    try {
      const { avatarUrl } = updateAvatarSchema.parse(req.body ?? {});
      const profile = await req.repo!.updateAvatarUrl(avatarUrl);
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
