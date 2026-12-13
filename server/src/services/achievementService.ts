import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AchievementItem,
  AchievementRow,
  AchievementsResponse,
  HabitRow,
} from '../types/index.js';
import {
  addDays,
  buildHeatmap,
  calculateBestStreak,
  getWeekStartMonday,
  isValidDateString,
} from './streakService.js';

interface AchievementDefinition {
  code: string;
  title: string;
  description: string;
  icon: string;
  target: number;
  getMetric: (ctx: AchievementMetricsContext) => number;
}

interface AchievementMetricsContext {
  habitsCount: number;
  totalCheckins: number;
  maxBestStreak: number;
  perfectWeekScore: number;
}

export const ACHIEVEMENT_CATALOG: readonly AchievementDefinition[] = [
  {
    code: 'first_habit',
    title: 'Первая привычка',
    description: 'Создайте свою первую привычку в трекере',
    icon: 'sparkles',
    target: 1,
    getMetric: (ctx) => ctx.habitsCount,
  },
  {
    code: 'first_checkin',
    title: 'Первый шаг',
    description: 'Отметьте выполнение привычки в первый раз',
    icon: 'check-circle',
    target: 1,
    getMetric: (ctx) => ctx.totalCheckins,
  },
  {
    code: 'habit_collector',
    title: 'Коллекционер привычек',
    description: 'Создайте 5 привычек для разных сфер жизни',
    icon: 'layers',
    target: 5,
    getMetric: (ctx) => ctx.habitsCount,
  },
  {
    code: 'streak_3',
    title: 'Разгон: 3 дня подряд',
    description: 'Достигните серии из 3 дней подряд по любой привычке',
    icon: 'flame',
    target: 3,
    getMetric: (ctx) => ctx.maxBestStreak,
  },
  {
    code: 'streak_7',
    title: 'Серия 7 дней',
    description: 'Поддерживайте непрерывную серию 7 дней подряд',
    icon: 'flame',
    target: 7,
    getMetric: (ctx) => ctx.maxBestStreak,
  },
  {
    code: 'streak_30',
    title: 'Железная дисциплина',
    description: 'Достигните серии из 30 дней подряд по одной привычке',
    icon: 'trophy',
    target: 30,
    getMetric: (ctx) => ctx.maxBestStreak,
  },
  {
    code: 'perfect_week',
    title: 'Идеальная неделя',
    description: 'Выполните недельную цель на 100% по всем привычкам за календарную неделю',
    icon: 'award',
    target: 100,
    getMetric: (ctx) => ctx.perfectWeekScore,
  },
  {
    code: 'completions_50',
    title: 'Мастер регулярности',
    description: 'Сделайте 50 отметок выполнения привычек за всё время',
    icon: 'star',
    target: 50,
    getMetric: (ctx) => ctx.totalCheckins,
  },
];

function calculatePerfectWeekScore(
  habits: HabitRow[],
  datesByHabit: Map<string, string[]>,
  allCheckinDates: string[],
  today: string,
): number {
  if (habits.length === 0) {
    return 0;
  }

  const weekStarts = new Set<string>([getWeekStartMonday(today)]);
  for (const dateStr of allCheckinDates) {
    weekStarts.add(getWeekStartMonday(dateStr));
  }

  const uniqueDatesByHabit = new Map<string, string[]>();
  for (const habit of habits) {
    const rawDates = datesByHabit.get(habit.id) ?? [];
    uniqueDatesByHabit.set(habit.id, Array.from(new Set(rawDates)));
  }

  let bestScore = 0;

  for (const weekStart of weekStarts) {
    const weekEnd = addDays(weekStart, 6);
    let ratioSum = 0;
    let allHabitsMetTarget = true;

    for (const habit of habits) {
      const safeTarget = Math.max(1, Math.min(7, habit.target_days_per_week));
      const habitDates = uniqueDatesByHabit.get(habit.id) ?? [];
      let completedInWeek = 0;

      for (const d of habitDates) {
        if (d >= weekStart && d <= weekEnd && d <= today) {
          completedInWeek += 1;
        }
      }

      if (completedInWeek < safeTarget) {
        allHabitsMetTarget = false;
      }

      const ratio = Math.min(1, completedInWeek / safeTarget);
      ratioSum += ratio;
    }

    const roundedScore = Math.round((ratioSum / habits.length) * 100);
    const weekScore = allHabitsMetTarget ? 100 : Math.min(99, roundedScore);

    if (weekScore > bestScore) {
      bestScore = weekScore;
    }
  }

  return bestScore;
}

export function getUserAchievements(
  db: DatabaseSync,
  userId: string,
  today: string,
): AchievementsResponse {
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
      `SELECT hl.habit_id, hl.completed_date
       FROM habit_logs hl
       JOIN habits h ON h.id = hl.habit_id
       WHERE hl.user_id = ? AND h.user_id = ? AND hl.completed_date <= ?
       ORDER BY hl.completed_date ASC`,
    )
    .all(userId, userId, today) as Array<{ habit_id: string; completed_date: string }>;

  const datesByHabit = new Map<string, string[]>();
  const logsByDate = new Map<string, number>();
  const validLogDates: string[] = [];

  for (const log of logs) {
    if (!isValidDateString(log.completed_date) || log.completed_date > today) {
      continue;
    }
    validLogDates.push(log.completed_date);

    const list = datesByHabit.get(log.habit_id);
    if (list) {
      list.push(log.completed_date);
    } else {
      datesByHabit.set(log.habit_id, [log.completed_date]);
    }

    logsByDate.set(log.completed_date, (logsByDate.get(log.completed_date) ?? 0) + 1);
  }

  let maxBestStreak = 0;
  for (const habit of habits) {
    const habitDates = datesByHabit.get(habit.id) ?? [];
    const best = calculateBestStreak(habitDates);
    if (best > maxBestStreak) {
      maxBestStreak = best;
    }
  }

  const metricsContext: AchievementMetricsContext = {
    habitsCount: habits.length,
    totalCheckins: validLogDates.length,
    maxBestStreak,
    perfectWeekScore: calculatePerfectWeekScore(activeHabits, datesByHabit, validLogDates, today),
  };

  const savedRows = db
    .prepare(
      `SELECT id, user_id, achievement_code, unlocked_at
       FROM achievements
       WHERE user_id = ?`,
    )
    .all(userId) as unknown as AchievementRow[];

  const savedByCode = new Map<string, AchievementRow>();
  for (const row of savedRows) {
    savedByCode.set(row.achievement_code, row);
  }

  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO achievements (id, user_id, achievement_code, unlocked_at)
     VALUES (?, ?, ?, ?)`,
  );
  const selectOneStmt = db.prepare(
    `SELECT id, user_id, achievement_code, unlocked_at
     FROM achievements
     WHERE user_id = ? AND achievement_code = ?`,
  );

  let unlockedCount = 0;

  const achievements: AchievementItem[] = ACHIEVEMENT_CATALOG.map((def) => {
    const rawProgress = def.getMetric(metricsContext);
    let saved = savedByCode.get(def.code);

    if (!saved && rawProgress >= def.target) {
      const nowIso = new Date().toISOString();
      insertStmt.run(crypto.randomUUID(), userId, def.code, nowIso);
      saved = selectOneStmt.get(userId, def.code) as unknown as AchievementRow | undefined;
      if (saved) {
        savedByCode.set(def.code, saved);
      }
    }

    if (saved) {
      unlockedCount += 1;
      return {
        code: def.code,
        title: def.title,
        description: def.description,
        icon: def.icon,
        unlocked: true,
        unlockedAt: saved.unlocked_at,
        progress: def.target,
        target: def.target,
        percentage: 100,
      };
    }

    const progress = Math.min(def.target, Math.max(0, rawProgress));
    const percentage = Math.min(100, Math.round((progress / def.target) * 100));

    return {
      code: def.code,
      title: def.title,
      description: def.description,
      icon: def.icon,
      unlocked: false,
      unlockedAt: null,
      progress,
      target: def.target,
      percentage,
    };
  });

  const totalCount = ACHIEVEMENT_CATALOG.length;
  const completionPercentage =
    totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0;

  const heatmapDenom = activeHabits.length > 0 ? activeHabits.length : habits.length;

  return {
    achievements,
    summary: {
      unlockedCount,
      totalCount,
      completionPercentage,
    },
    monthlyHeatmap: buildHeatmap(heatmapDenom, logsByDate, today, 30),
  };
}
