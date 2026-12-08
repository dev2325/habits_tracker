import type { DatabaseSync } from 'node:sqlite';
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

export function createExportRouter(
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

      const rows = db
        .prepare(
          `SELECT
             hl.completed_date AS completed_date,
             h.id AS habit_id,
             h.title AS habit_title,
             h.category AS category,
             h.target_days_per_week AS target_days_per_week,
             hl.created_at AS logged_at
           FROM habit_logs hl
           JOIN habits h ON h.id = hl.habit_id
           WHERE hl.user_id = ? AND h.user_id = ? AND hl.completed_date <= ?
           ORDER BY hl.completed_date DESC, h.title ASC`,
        )
        .all(userId, userId, today) as unknown as ExportLogRow[];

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
