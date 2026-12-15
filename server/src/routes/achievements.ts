import { Router } from 'express';
import { getUserAchievements } from '../services/achievementService.js';
import { getTodayUTC, isValidDateString } from '../services/streakService.js';
import { AppError } from '../types/index.js';

export function createAchievementsRouter(getToday: () => string = getTodayUTC): Router {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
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

      const response = await getUserAchievements(req.repo!, today);
      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
