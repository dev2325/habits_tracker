import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import { getUserAchievements } from '../services/achievementService.js';
import { getTodayUTC, isValidDateString } from '../services/streakService.js';
import { AppError } from '../types/index.js';

export function createAchievementsRouter(
  db: DatabaseSync,
  getToday: () => string = getTodayUTC,
): Router {
  const router = Router();

  router.get('/', (req, res, next) => {
    try {
      const userId = req.user!.id;
      let today = getToday();

      if (typeof req.query.today === 'string' && req.query.today.trim().length > 0) {
        if (!isValidDateString(req.query.today)) {
          throw new AppError(
            400,
            'Некорректный формат даты today (ожидается YYYY-MM-DD)',
            'INVALID_DATE',
          );
        }
        today = req.query.today;
      }

      const response = getUserAchievements(db, userId, today);
      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
