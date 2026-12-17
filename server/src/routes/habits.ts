import { Router } from 'express';
import { z } from 'zod';
import type { HabitStatusFilter } from '../db/repository.js';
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

export function buildHabitWithStats(
  row: HabitRow,
  allDates: string[],
  today: string,
  currentStreakOverride?: number,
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
    currentStreak: currentStreakOverride ?? calculateCurrentStreak(allDates, today),
    bestStreak: calculateBestStreak(allDates),
    completedToday: allDates.includes(today),
    weeklyProgress: calculateWeeklyProgress(allDates, today, row.target_days_per_week),
    completedDates,
    totalCompletions: new Set(allDates).size,
  };
}

function notFound(): AppError {
  return new AppError(404, 'Привычка не найдена', 'HABIT_NOT_FOUND');
}

export function createHabitsRouter(getToday: () => string = getTodayUTC): Router {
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

  const resolveHabitStatus = (rawStatus: unknown): HabitStatusFilter => {
    if (rawStatus === undefined || (typeof rawStatus === 'string' && rawStatus.trim().length === 0)) {
      return 'active';
    }
    return habitStatusSchema.parse(rawStatus);
  };

  router.get('/', async (req, res, next) => {
    try {
      const repo = req.repo!;
      const today = resolveReferenceToday(req.query.today);
      const status = resolveHabitStatus(req.query.status);

      const [habits, logs] = await Promise.all([repo.listHabits(status), repo.listLogs()]);

      const logsMap = new Map<string, string[]>();
      for (const log of logs) {
        const list = logsMap.get(log.habit_id);
        if (list) {
          list.push(log.completed_date);
        } else {
          logsMap.set(log.habit_id, [log.completed_date]);
        }
      }

      const streaks = await Promise.all(habits.map((habit) => repo.getHabitStreak(habit.id, today)));

      res.json({
        habits: habits.map((habit, index) =>
          buildHabitWithStats(habit, logsMap.get(habit.id) ?? [], today, streaks[index]),
        ),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const today = resolveReferenceToday(req.query.today);
      const parsed = createHabitSchema.parse(req.body);

      const created = await req.repo!.createHabit(parsed);
      const currentStreak = await req.repo!.getHabitStreak(created.id, today);
      res.status(201).json({ habit: buildHabitWithStats(created, [], today, currentStreak) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id/archive', async (req, res, next) => {
    try {
      const repo = req.repo!;
      const habitId = String(req.params.id);
      const today = resolveReferenceToday(req.query.today);

      const existing = await repo.getHabit(habitId);
      if (!existing) throw notFound();

      let target: HabitRow = existing;
      if (existing.archived_at === null) {
        const archived = await repo.setHabitArchived(habitId, new Date().toISOString());
        if (!archived) throw notFound();
        target = archived;
      }

      const [dates, currentStreak] = await Promise.all([
        repo.listHabitDates(habitId),
        repo.getHabitStreak(habitId, today),
      ]);
      res.json({ habit: buildHabitWithStats(target, dates, today, currentStreak) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id/restore', async (req, res, next) => {
    try {
      const repo = req.repo!;
      const habitId = String(req.params.id);
      const today = resolveReferenceToday(req.query.today);

      const existing = await repo.getHabit(habitId);
      if (!existing) throw notFound();

      const restored = await repo.setHabitArchived(habitId, null);
      if (!restored) throw notFound();

      const [dates, currentStreak] = await Promise.all([
        repo.listHabitDates(habitId),
        repo.getHabitStreak(habitId, today),
      ]);
      res.json({ habit: buildHabitWithStats(restored, dates, today, currentStreak) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const repo = req.repo!;
      const habitId = String(req.params.id);
      const today = resolveReferenceToday(req.query.today);
      const parsed = updateHabitSchema.parse(req.body);

      const existing = await repo.getHabit(habitId);
      if (!existing) throw notFound();

      const updated = await repo.updateHabit(habitId, {
        title: parsed.title ?? existing.title,
        description: parsed.description ?? existing.description,
        category: parsed.category ?? existing.category,
        color: parsed.color ?? existing.color,
        icon: parsed.icon ?? existing.icon,
        target_days_per_week: parsed.targetDaysPerWeek ?? existing.target_days_per_week,
        updated_at: new Date().toISOString(),
      });
      if (!updated) throw notFound();

      const [dates, currentStreak] = await Promise.all([
        repo.listHabitDates(habitId),
        repo.getHabitStreak(habitId, today),
      ]);
      res.json({ habit: buildHabitWithStats(updated, dates, today, currentStreak) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const habitId = String(req.params.id);
      const deleted = await req.repo!.deleteHabit(habitId);
      if (!deleted) throw notFound();
      res.json({ deleted: true, id: habitId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/toggle', async (req, res, next) => {
    try {
      const repo = req.repo!;
      const habitId = String(req.params.id);
      const today = resolveReferenceToday(req.query.today);
      const parsed = toggleSchema.parse(req.body ?? {});
      const targetDate = parsed.date ?? today;

      const habit = await repo.getHabit(habitId);
      if (!habit) throw notFound();

      if (habit.archived_at !== null) {
        throw new AppError(400, 'Нельзя отмечать выполнение архивной привычки', 'HABIT_ARCHIVED');
      }

      if (!isValidDateString(targetDate)) {
        throw new AppError(400, 'Некорректный формат даты (ожидается YYYY-MM-DD)', 'INVALID_DATE');
      }

      if (targetDate > today) {
        throw new AppError(400, 'Нельзя отмечать привычки на будущие даты', 'FUTURE_DATE');
      }

      let completed: boolean;
      if (await repo.hasLog(habitId, targetDate)) {
        await repo.removeLog(habitId, targetDate);
        completed = false;
      } else {
        await repo.addLog(habitId, targetDate);
        completed = true;
      }

      const [dates, currentStreak] = await Promise.all([
        repo.listHabitDates(habitId),
        repo.getHabitStreak(habitId, today),
      ]);
      res.json({
        completed,
        date: targetDate,
        habit: buildHabitWithStats(habit, dates, today, currentStreak),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
