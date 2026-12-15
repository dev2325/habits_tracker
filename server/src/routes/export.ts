import { Router } from 'express';
import { getTodayUTC, isValidDateString } from '../services/streakService.js';
import { AppError } from '../types/index.js';

interface ExportLogRow {
  completed_date: string;
  habit_id: string;
  habit_title: string;
  category: string;
  target_days_per_week: number;
  logged_at: string;
}

const CSV_HEADER =
  'completed_date,habit_id,habit_title,category,target_days_per_week,logged_at';

export function escapeCsvField(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function createExportRouter(getToday: () => string = getTodayUTC): Router {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const repo = req.repo!;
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

      const [habits, logs] = await Promise.all([repo.listHabits('all'), repo.listLogs()]);
      const habitsById = new Map(habits.map((h) => [h.id, h]));

      const rows: ExportLogRow[] = [];
      for (const log of logs) {
        const habit = habitsById.get(log.habit_id);
        if (!habit || log.completed_date > today) continue;
        rows.push({
          completed_date: log.completed_date,
          habit_id: habit.id,
          habit_title: habit.title,
          category: habit.category,
          target_days_per_week: habit.target_days_per_week,
          logged_at: log.created_at,
        });
      }
      // completed_date DESC, habit_title ASC (бинарное сравнение, как раньше в SQLite)
      rows.sort((a, b) =>
        a.completed_date !== b.completed_date
          ? (a.completed_date < b.completed_date ? 1 : -1)
          : a.habit_title < b.habit_title
            ? -1
            : a.habit_title > b.habit_title
              ? 1
              : 0,
      );

      const lines = rows.map((row) =>
        [
          escapeCsvField(row.completed_date),
          escapeCsvField(row.habit_id),
          escapeCsvField(row.habit_title),
          escapeCsvField(row.category),
          escapeCsvField(row.target_days_per_week),
          escapeCsvField(row.logged_at),
        ].join(','),
      );

      const csvBody = `${[CSV_HEADER, ...lines].join('\n')}\n`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="habits-export-${today}.csv"`,
      );
      res.status(200).send(csvBody);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
