import type {
  CategoryStat,
  HabitCategory,
  HabitRow,
  HeatmapDay,
  WeekdayStat,
  WeeklyProgress,
} from '../types/index.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WEEKDAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const;

export function formatDateUTC(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayUTC(now: Date = new Date()): string {
  return formatDateUTC(now);
}

export function parseDateUTC(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function isValidDateString(dateStr: string): boolean {
  if (!DATE_REGEX.test(dateStr)) {
    return false;
  }
  const parsed = parseDateUTC(dateStr);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  return formatDateUTC(parsed) === dateStr;
}

export function addDays(dateStr: string, deltaDays: number): string {
  const parsed = parseDateUTC(dateStr);
  return formatDateUTC(new Date(parsed.getTime() + deltaDays * MS_PER_DAY));
}

export function diffDays(fromStr: string, toStr: string): number {
  const from = parseDateUTC(fromStr).getTime();
  const to = parseDateUTC(toStr).getTime();
  return Math.round((to - from) / MS_PER_DAY);
}

/**
 * Returns Monday = 0, ..., Sunday = 6
 */
export function getWeekdayIndex(dateStr: string): number {
  const utcDay = parseDateUTC(dateStr).getUTCDay();
  return utcDay === 0 ? 6 : utcDay - 1;
}

export function getWeekStartMonday(dateStr: string): string {
  const offset = getWeekdayIndex(dateStr);
  return addDays(dateStr, -offset);
}

/**
 * Current consecutive streak ending on today or yesterday
 * (so an active streak doesn't reset before the user checks in today).
 */
export function calculateCurrentStreak(dates: string[], today: string): number {
  const validDates = new Set(dates.filter((d) => isValidDateString(d) && d <= today));
  if (validDates.size === 0) {
    return 0;
  }

  const yesterday = addDays(today, -1);
  let cursor: string;

  if (validDates.has(today)) {
    cursor = today;
  } else if (validDates.has(yesterday)) {
    cursor = yesterday;
  } else {
    return 0;
  }

  let streak = 0;
  while (validDates.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }

  return streak;
}

/**
 * Longest consecutive day streak across all recorded dates.
 */
export function calculateBestStreak(dates: string[]): number {
  const uniqueSorted = Array.from(new Set(dates.filter(isValidDateString))).sort();
  if (uniqueSorted.length === 0) {
    return 0;
  }

  let best = 1;
  let current = 1;

  for (let i = 1; i < uniqueSorted.length; i += 1) {
    if (diffDays(uniqueSorted[i - 1], uniqueSorted[i]) === 1) {
      current += 1;
      if (current > best) {
        best = current;
      }
    } else {
      current = 1;
    }
  }

  return best;
}

/**
 * Progress for the current calendar week (Monday..Sunday).
 */
export function calculateWeeklyProgress(
  dates: string[],
  today: string,
  targetDaysPerWeek: number,
): WeeklyProgress {
  const safeTarget = Math.max(1, Math.min(7, targetDaysPerWeek));
  const weekStart = getWeekStartMonday(today);
  const weekEnd = addDays(weekStart, 6);

  const uniqueInWeek = new Set(
    dates.filter((d) => isValidDateString(d) && d >= weekStart && d <= weekEnd && d <= today),
  );

  const completed = uniqueInWeek.size;
  const percentage = Math.min(100, Math.round((completed / safeTarget) * 100));

  return {
    completed,
    target: safeTarget,
    percentage,
  };
}

/**
 * Completion rate over the last N days relative to targetDaysPerWeek.
 */
export function calculateCompletionRate(
  dates: string[],
  today: string,
  targetDaysPerWeek = 7,
  days = 30,
): number {
  const startDate = addDays(today, -(days - 1));
  const uniqueInRange = new Set(
    dates.filter((d) => isValidDateString(d) && d >= startDate && d <= today),
  );
  const expected = Math.max(1, (Math.max(1, Math.min(7, targetDaysPerWeek)) / 7) * days);
  return Math.min(100, Math.round((uniqueInRange.size / expected) * 100));
}

/**
 * Builds an N-day (default 84 = 12 weeks) activity heatmap with intensity levels 0..4.
 */
export function buildHeatmap(
  habitsCount: number,
  logsByDate: Map<string, number>,
  today: string,
  days = 84,
): HeatmapDay[] {
  const result: HeatmapDay[] = [];
  const startDate = addDays(today, -(days - 1));

  for (let i = 0; i < days; i += 1) {
    const date = addDays(startDate, i);
    const count = logsByDate.get(date) ?? 0;

    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (count > 0) {
      const denom = Math.max(1, habitsCount);
      const ratio = count / denom;
      if (ratio <= 0.25) {
        level = 1;
      } else if (ratio <= 0.5) {
        level = 2;
      } else if (ratio <= 0.75) {
        level = 3;
      } else {
        level = 4;
      }
    }

    result.push({
      date,
      count,
      totalHabits: habitsCount,
      level,
    });
  }

  return result;
}

/**
 * Aggregates completions by weekday (Monday..Sunday) over the last N days.
 */
export function buildWeekdayStats(
  logs: Array<{ completed_date: string }>,
  habitsCount: number,
  today: string,
  days = 84,
): WeekdayStat[] {
  const startDate = addDays(today, -(days - 1));
  const counts = [0, 0, 0, 0, 0, 0, 0];
  const dayOccurrences = [0, 0, 0, 0, 0, 0, 0];

  for (let i = 0; i < days; i += 1) {
    const d = addDays(startDate, i);
    dayOccurrences[getWeekdayIndex(d)] += 1;
  }

  for (const log of logs) {
    if (
      isValidDateString(log.completed_date) &&
      log.completed_date >= startDate &&
      log.completed_date <= today
    ) {
      counts[getWeekdayIndex(log.completed_date)] += 1;
    }
  }

  return WEEKDAY_LABELS.map((label, dayIndex) => {
    const possible = habitsCount * dayOccurrences[dayIndex];
    const rate =
      possible > 0 ? Math.min(100, Math.round((counts[dayIndex] / possible) * 100)) : 0;

    return {
      dayIndex,
      label,
      count: counts[dayIndex],
      rate,
    };
  });
}

/**
 * Aggregates 30-day completion statistics grouped by habit category.
 */
export function buildCategoryStats(
  habits: HabitRow[],
  datesByHabitId: Map<string, string[]>,
  today: string,
  days = 30,
): CategoryStat[] {
  const startDate = addDays(today, -(days - 1));
  const grouped = new Map<
    HabitCategory,
    { habitCount: number; completions: number; expected: number }
  >();

  for (const habit of habits) {
    const dates = datesByHabitId.get(habit.id) ?? [];
    const completionsInRange = new Set(
      dates.filter((d) => isValidDateString(d) && d >= startDate && d <= today),
    ).size;
    const expected = (Math.max(1, Math.min(7, habit.target_days_per_week)) / 7) * days;

    const current = grouped.get(habit.category) ?? {
      habitCount: 0,
      completions: 0,
      expected: 0,
    };
    current.habitCount += 1;
    current.completions += completionsInRange;
    current.expected += expected;
    grouped.set(habit.category, current);
  }

  return Array.from(grouped.entries())
    .map(([category, stats]) => ({
      category,
      habitCount: stats.habitCount,
      completionsLast30Days: stats.completions,
      rate:
        stats.expected > 0
          ? Math.min(100, Math.round((stats.completions / stats.expected) * 100))
          : 0,
    }))
    .sort((a, b) => b.rate - a.rate || b.habitCount - a.habitCount);
}
