import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import {
  buildCategoryStats,
  buildHeatmap,
  buildWeekdayStats,
  calculateBestStreak,
  calculateCompletionRate,
  calculateCurrentStreak,
  calculateWeeklyProgress,
  getTodayUTC,
  isValidDateString,
} from '../services/streakService.js';
import type { HabitRanking, HabitRow, StatsOverview } from '../types/index.js';
import { AppError } from '../types/index.js';

export function createStatsRouter(
  db: DatabaseSync,
  getToday: () => string = getTodayUTC,
): Router {
  const router = Router();

  router.get('/overview', (req, res, next) => {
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

      const habits = db
        .prepare(
          `SELECT id, user_id, title, description, category, color, icon,
                  target_days_per_week, archived_at, created_at, updated_at
           FROM habits
           WHERE user_id = ?
           ORDER BY created_at DESC`,
        )
        .all(userId) as unknown as HabitRow[];

      const activeHabits = habits.filter((h) => !h.archived_at);

      const logs = db
        .prepare(
          `SELECT habit_id, completed_date
           FROM habit_logs
           WHERE user_id = ?
           ORDER BY completed_date ASC`,
        )
        .all(userId) as Array<{ habit_id: string; completed_date: string }>;

      const datesByHabit = new Map<string, string[]>();
      const logsByDate = new Map<string, number>();

      for (const log of logs) {
        const list = datesByHabit.get(log.habit_id);
        if (list) {
          list.push(log.completed_date);
        } else {
          datesByHabit.set(log.habit_id, [log.completed_date]);
        }

        if (log.completed_date <= today) {
          logsByDate.set(log.completed_date, (logsByDate.get(log.completed_date) ?? 0) + 1);
        }
      }

      let bestStreakOverall = 0;
      for (const habit of habits) {
        const dates = datesByHabit.get(habit.id) ?? [];
        const bestStreak = calculateBestStreak(dates);
        if (bestStreak > bestStreakOverall) {
          bestStreakOverall = bestStreak;
        }
      }

      const totalHabits = activeHabits.length;
      let completedToday = 0;
      let weeklyPercentageSum = 0;

      const habitRankings: HabitRanking[] = activeHabits.map((habit) => {
        const dates = datesByHabit.get(habit.id) ?? [];
        const currentStreak = calculateCurrentStreak(dates, today);
        const bestStreak = calculateBestStreak(dates);
        const weekly = calculateWeeklyProgress(dates, today, habit.target_days_per_week);
        const completionRate30Days = calculateCompletionRate(
          dates,
          today,
          habit.target_days_per_week,
          30,
        );

        if (dates.includes(today)) {
          completedToday += 1;
        }
        weeklyPercentageSum += weekly.percentage;

        return {
          id: habit.id,
          title: habit.title,
          category: habit.category,
          color: habit.color,
          icon: habit.icon,
          currentStreak,
          bestStreak,
          completionRate30Days,
          totalCompletions: new Set(dates).size,
        };
      });

      habitRankings.sort(
        (a, b) =>
          b.completionRate30Days - a.completionRate30Days ||
          b.currentStreak - a.currentStreak ||
          b.totalCompletions - a.totalCompletions,
      );

      const todayRate = totalHabits > 0 ? Math.round((completedToday / totalHabits) * 100) : 0;
      const weeklyRate = totalHabits > 0 ? Math.round(weeklyPercentageSum / totalHabits) : 0;
      const historyDenom = activeHabits.length > 0 ? activeHabits.length : habits.length;

      const overview: StatsOverview = {
        kpi: {
          totalHabits,
          completedToday,
          todayRate,
          weeklyRate,
          bestStreak: bestStreakOverall,
          totalCompletions: logs.length,
        },
        heatmap: buildHeatmap(historyDenom, logsByDate, today, 84),
        weekdayBreakdown: buildWeekdayStats(logs, historyDenom, today, 84),
        categoryBreakdown: buildCategoryStats(activeHabits, datesByHabit, today, 30),
        habitRankings,
      };

      res.json(overview);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
