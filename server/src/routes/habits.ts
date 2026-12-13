import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import { z } from 'zod';
import {
  addDays,
  calculateBestStreak,
  calculateCurrentStreak,
  calculateWeeklyProgress,
  getTodayUTC,
  isValidDateString,
} from '../services/streakService.js';
import type { HabitRow, HabitWithStats } from '../types/index.js';
import { AppError, HABIT_CATEGORIES } from '../types/index.js';

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const createHabitSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Название привычки обязательно')
    .max(80, 'Название не должно превышать 80 символов'),
  description: z
    .string()
    .trim()
    .max(300, 'Описание не должно превышать 300 символов')
    .optional()
    .default(''),
  category: z.enum(HABIT_CATEGORIES).optional().default('other'),
  color: z
    .string()
    .regex(HEX_COLOR_REGEX, 'Цвет должен быть в формате #RRGGBB')
    .optional()
    .default('#10b981'),
  icon: z
    .string()
    .trim()
    .min(1, 'Выберите иконку')
    .max(32, 'Некорректная иконка')
    .optional()
    .default('sparkles'),
  targetDaysPerWeek: z
    .number()
    .int('Цель должна быть целым числом')
    .min(1, 'Минимум 1 день в неделю')
    .max(7, 'Максимум 7 дней в неделю')
    .optional()
    .default(7),
});

const updateHabitSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Название привычки не может быть пустым')
    .max(80, 'Название не должно превышать 80 символов')
    .optional(),
  description: z
    .string()
    .trim()
    .max(300, 'Описание не должно превышать 300 символов')
    .optional(),
  category: z.enum(HABIT_CATEGORIES).optional(),
  color: z.string().regex(HEX_COLOR_REGEX, 'Цвет должен быть в формате #RRGGBB').optional(),
  icon: z.string().trim().min(1).max(32).optional(),
  targetDaysPerWeek: z.number().int().min(1).max(7).optional(),
});

const toggleSchema = z.object({
  date: z.string().optional(),
});

const habitStatusSchema = z.enum(['active', 'archived', 'all'], {
  errorMap: () => ({
    message: 'Некорректный параметр status (допустимые значения: active, archived, all)',
  }),
});

const HABIT_SELECT_COLUMNS = `id, user_id, title, description, category, color, icon,
  target_days_per_week, archived_at, created_at, updated_at`;

export function buildHabitWithStats(
  row: HabitRow,
  allDates: string[],
  today: string,
): HabitWithStats {
  const windowStart = addDays(today, -83);
  const completedDates = Array.from(
    new Set(allDates.filter((d) => d >= windowStart && d <= today)),
  ).sort();

  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    description: row.description,
    category: row.category,
    color: row.color,
    icon: row.icon,
    targetDaysPerWeek: row.target_days_per_week,
    isArchived: Boolean(row.archived_at),
    archivedAt: row.archived_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    currentStreak: calculateCurrentStreak(allDates, today),
    bestStreak: calculateBestStreak(allDates),
    completedToday: allDates.includes(today),
    weeklyProgress: calculateWeeklyProgress(allDates, today, row.target_days_per_week),
    completedDates,
    totalCompletions: new Set(allDates).size,
  };
}

function getLogsByHabit(db: DatabaseSync, userId: string): Map<string, string[]> {
  const rows = db
    .prepare(
      `SELECT habit_id, completed_date
       FROM habit_logs
       WHERE user_id = ?
       ORDER BY completed_date ASC`,
    )
    .all(userId) as Array<{ habit_id: string; completed_date: string }>;

  const map = new Map<string, string[]>();
  for (const r of rows) {
    const list = map.get(r.habit_id);
    if (list) {
      list.push(r.completed_date);
    } else {
      map.set(r.habit_id, [r.completed_date]);
    }
  }
  return map;
}

function getSingleHabitDates(db: DatabaseSync, habitId: string): string[] {
  const rows = db
    .prepare(
      `SELECT completed_date
       FROM habit_logs
       WHERE habit_id = ?
       ORDER BY completed_date ASC`,
    )
    .all(habitId) as Array<{ completed_date: string }>;

  return rows.map((r) => r.completed_date);
}

export function createHabitsRouter(
  db: DatabaseSync,
  getToday: () => string = getTodayUTC,
): Router {
  const router = Router();

  const resolveReferenceToday = (rawToday: unknown): string => {
    if (typeof rawToday === 'string' && rawToday.trim().length > 0) {
      if (!isValidDateString(rawToday)) {
        throw new AppError(400, 'Некорректный формат даты today (ожидается YYYY-MM-DD)', 'INVALID_DATE');
      }
      return rawToday;
    }
    return getToday();
  };

  const resolveHabitStatus = (rawStatus: unknown): 'active' | 'archived' | 'all' => {
    if (rawStatus === undefined || (typeof rawStatus === 'string' && rawStatus.trim().length === 0)) {
      return 'active';
    }
    return habitStatusSchema.parse(rawStatus);
  };

  router.get('/', (req, res, next) => {
    try {
      const userId = req.user!.id;
      const today = resolveReferenceToday(req.query.today);
      const status = resolveHabitStatus(req.query.status);

      const whereClause =
        status === 'active'
          ? 'WHERE user_id = ? AND archived_at IS NULL'
          : status === 'archived'
            ? 'WHERE user_id = ? AND archived_at IS NOT NULL'
            : 'WHERE user_id = ?';

      const habits = db
        .prepare(
          `SELECT ${HABIT_SELECT_COLUMNS}
           FROM habits
           ${whereClause}
           ORDER BY created_at DESC`,
        )
        .all(userId) as unknown as HabitRow[];

      const logsMap = getLogsByHabit(db, userId);
      const enriched = habits.map((habit) =>
        buildHabitWithStats(habit, logsMap.get(habit.id) ?? [], today),
      );

      res.json({ habits: enriched });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', (req, res, next) => {
    try {
      const userId = req.user!.id;
      const today = resolveReferenceToday(req.query.today);
      const parsed = createHabitSchema.parse(req.body);

      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO habits (
           id, user_id, title, description, category, color, icon,
           target_days_per_week, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        userId,
        parsed.title,
        parsed.description,
        parsed.category,
        parsed.color,
        parsed.icon,
        parsed.targetDaysPerWeek,
        now,
        now,
      );

      const created = db
        .prepare(
          `SELECT ${HABIT_SELECT_COLUMNS}
           FROM habits WHERE id = ?`,
        )
        .get(id) as unknown as HabitRow;

      res.status(201).json({ habit: buildHabitWithStats(created, [], today) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id/archive', (req, res, next) => {
    try {
      const userId = req.user!.id;
      const habitId = String(req.params.id);
      const today = resolveReferenceToday(req.query.today);

      const existing = db
        .prepare(
          `SELECT ${HABIT_SELECT_COLUMNS}
           FROM habits
           WHERE id = ? AND user_id = ?`,
        )
        .get(habitId, userId) as unknown as HabitRow | undefined;

      if (!existing) {
        throw new AppError(404, 'Привычка не найдена', 'HABIT_NOT_FOUND');
      }

      let targetRow = existing;
      if (existing.archived_at === null) {
        const nowIso = new Date().toISOString();
        db.prepare(
          `UPDATE habits
           SET archived_at = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`,
        ).run(nowIso, nowIso, habitId, userId);

        targetRow = db
          .prepare(
            `SELECT ${HABIT_SELECT_COLUMNS}
             FROM habits
             WHERE id = ? AND user_id = ?`,
          )
          .get(habitId, userId) as unknown as HabitRow;
      }

      const dates = getSingleHabitDates(db, habitId);
      res.json({ habit: buildHabitWithStats(targetRow, dates, today) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id/restore', (req, res, next) => {
    try {
      const userId = req.user!.id;
      const habitId = String(req.params.id);
      const today = resolveReferenceToday(req.query.today);

      const existing = db
        .prepare(
          `SELECT ${HABIT_SELECT_COLUMNS}
           FROM habits
           WHERE id = ? AND user_id = ?`,
        )
        .get(habitId, userId) as unknown as HabitRow | undefined;

      if (!existing) {
        throw new AppError(404, 'Привычка не найдена', 'HABIT_NOT_FOUND');
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        `UPDATE habits
         SET archived_at = NULL, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(nowIso, habitId, userId);

      const updatedRow = db
        .prepare(
          `SELECT ${HABIT_SELECT_COLUMNS}
           FROM habits
           WHERE id = ? AND user_id = ?`,
        )
        .get(habitId, userId) as unknown as HabitRow;

      const dates = getSingleHabitDates(db, habitId);
      res.json({ habit: buildHabitWithStats(updatedRow, dates, today) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', (req, res, next) => {
    try {
      const userId = req.user!.id;
      const habitId = String(req.params.id);
      const today = resolveReferenceToday(req.query.today);
      const parsed = updateHabitSchema.parse(req.body);

      const existing = db
        .prepare(
          `SELECT ${HABIT_SELECT_COLUMNS}
           FROM habits
           WHERE id = ? AND user_id = ?`,
        )
        .get(habitId, userId) as unknown as HabitRow | undefined;

      if (!existing) {
        throw new AppError(404, 'Привычка не найдена', 'HABIT_NOT_FOUND');
      }

      const updatedAt = new Date().toISOString();
      const nextTitle = parsed.title ?? existing.title;
      const nextDescription = parsed.description ?? existing.description;
      const nextCategory = parsed.category ?? existing.category;
      const nextColor = parsed.color ?? existing.color;
      const nextIcon = parsed.icon ?? existing.icon;
      const nextTarget = parsed.targetDaysPerWeek ?? existing.target_days_per_week;

      db.prepare(
        `UPDATE habits
         SET title = ?, description = ?, category = ?, color = ?, icon = ?,
             target_days_per_week = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(
        nextTitle,
        nextDescription,
        nextCategory,
        nextColor,
        nextIcon,
        nextTarget,
        updatedAt,
        habitId,
        userId,
      );

      const updatedRow = db
        .prepare(
          `SELECT ${HABIT_SELECT_COLUMNS}
           FROM habits
           WHERE id = ? AND user_id = ?`,
        )
        .get(habitId, userId) as unknown as HabitRow;

      const dates = getSingleHabitDates(db, habitId);
      res.json({ habit: buildHabitWithStats(updatedRow, dates, today) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', (req, res, next) => {
    try {
      const userId = req.user!.id;
      const habitId = String(req.params.id);

      const result = db
        .prepare('DELETE FROM habits WHERE id = ? AND user_id = ?')
        .run(habitId, userId);

      if (result.changes === 0) {
        throw new AppError(404, 'Привычка не найдена', 'HABIT_NOT_FOUND');
      }

      res.json({ deleted: true, id: habitId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/toggle', (req, res, next) => {
    try {
      const userId = req.user!.id;
      const habitId = String(req.params.id);
      const today = resolveReferenceToday(req.query.today);
      const parsed = toggleSchema.parse(req.body ?? {});
      const targetDate = parsed.date ?? today;

      const habit = db
        .prepare(
          `SELECT ${HABIT_SELECT_COLUMNS}
           FROM habits
           WHERE id = ? AND user_id = ?`,
        )
        .get(habitId, userId) as unknown as HabitRow | undefined;

      if (!habit) {
        throw new AppError(404, 'Привычка не найдена', 'HABIT_NOT_FOUND');
      }

      if (habit.archived_at !== null) {
        throw new AppError(
          400,
          'Нельзя отмечать выполнение архивной привычки',
          'HABIT_ARCHIVED',
        );
      }

      if (!isValidDateString(targetDate)) {
        throw new AppError(
          400,
          'Некорректный формат даты (ожидается YYYY-MM-DD)',
          'INVALID_DATE',
        );
      }

      if (targetDate > today) {
        throw new AppError(400, 'Нельзя отмечать привычки на будущие даты', 'FUTURE_DATE');
      }

      const existingLog = db
        .prepare(
          `SELECT id FROM habit_logs
           WHERE habit_id = ? AND completed_date = ?`,
        )
        .get(habitId, targetDate) as { id: string } | undefined;

      let completed: boolean;
      if (existingLog) {
        db.prepare('DELETE FROM habit_logs WHERE id = ?').run(existingLog.id);
        completed = false;
      } else {
        db.prepare(
          `INSERT INTO habit_logs (id, habit_id, user_id, completed_date, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(crypto.randomUUID(), habitId, userId, targetDate, new Date().toISOString());
        completed = true;
      }

      const dates = getSingleHabitDates(db, habitId);
      res.json({
        completed,
        date: targetDate,
        habit: buildHabitWithStats(habit, dates, today),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
