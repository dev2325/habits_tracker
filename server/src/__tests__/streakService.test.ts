import { describe, expect, it } from 'vitest';
import {
  addDays,
  buildCategoryStats,
  buildHeatmap,
  buildWeekdayStats,
  calculateBestStreak,
  calculateCompletionRate,
  calculateCurrentStreak,
  calculateWeeklyProgress,
  diffDays,
  getWeekStartMonday,
  isValidDateString,
} from '../services/streakService.js';
import type { HabitRow } from '../types/index.js';

describe('streakService — date helpers', () => {
  it('validates YYYY-MM-DD strings strictly', () => {
    expect(isValidDateString('2026-12-08')).toBe(true);
    expect(isValidDateString('2024-02-29')).toBe(true);
    expect(isValidDateString('2026-02-29')).toBe(false);
    expect(isValidDateString('2026-13-01')).toBe(false);
    expect(isValidDateString('08-12-2026')).toBe(false);
    expect(isValidDateString('invalid')).toBe(false);
  });

  it('adds days and calculates day differences across month and year boundaries', () => {
    expect(addDays('2025-12-31', 1)).toBe('2026-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(diffDays('2025-12-30', '2026-01-02')).toBe(3);
  });

  it('finds Monday start of calendar week correctly', () => {
    // 2026-12-08 is Tuesday
    expect(getWeekStartMonday('2026-12-08')).toBe('2026-12-07');
    // 2026-12-13 is Sunday -> same week Monday is 2026-12-07
    expect(getWeekStartMonday('2026-12-13')).toBe('2026-12-07');
    // Monday itself
    expect(getWeekStartMonday('2026-12-07')).toBe('2026-12-07');
  });
});

describe('streakService — calculateCurrentStreak', () => {
  it('returns 0 for empty dates', () => {
    expect(calculateCurrentStreak([], '2026-12-08')).toBe(0);
  });

  it('counts consecutive days ending today', () => {
    const dates = ['2026-12-06', '2026-12-07', '2026-12-08'];
    expect(calculateCurrentStreak(dates, '2026-12-08')).toBe(3);
  });

  it('preserves active streak if completed yesterday (before today check-in)', () => {
    const dates = ['2026-12-05', '2026-12-06', '2026-12-07'];
    expect(calculateCurrentStreak(dates, '2026-12-08')).toBe(3);
  });

  it('resets streak to 0 if last completion was 2+ days ago', () => {
    const dates = ['2026-12-04', '2026-12-05', '2026-12-06'];
    expect(calculateCurrentStreak(dates, '2026-12-08')).toBe(0);
  });

  it('handles unsorted dates, duplicates, future dates, and year boundary', () => {
    const dates = [
      '2026-01-02',
      '2025-12-31',
      '2026-01-01',
      '2026-01-01',
      '2025-12-30',
      '2026-01-05', // future relative to today
    ];
    expect(calculateCurrentStreak(dates, '2026-01-02')).toBe(4);
  });
});

describe('streakService — calculateBestStreak', () => {
  it('returns 0 for empty dates and 1 for single day', () => {
    expect(calculateBestStreak([])).toBe(0);
    expect(calculateBestStreak(['2026-12-08'])).toBe(1);
  });

  it('finds the longest streak even when earlier than recent streak', () => {
    const dates = [
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      // gap
      '2026-12-07',
      '2026-12-08',
    ];
    expect(calculateBestStreak(dates)).toBe(5);
  });

  it('handles leap year transitions and duplicate dates', () => {
    const dates = ['2024-03-01', '2024-02-28', '2024-02-29', '2024-02-29'];
    expect(calculateBestStreak(dates)).toBe(3);
  });
});

describe('streakService — weekly progress & completion rate', () => {
  it('counts completions only within current Mon..Sun week', () => {
    const today = '2026-12-10'; // Thursday; week started Monday 2026-12-07
    const dates = [
      '2026-12-06', // previous Sunday (excluded)
      '2026-12-07',
      '2026-12-08',
      '2026-12-10',
    ];
    const progress = calculateWeeklyProgress(dates, today, 5);
    expect(progress).toEqual({
      completed: 3,
      target: 5,
      percentage: 60,
    });
  });

  it('caps weekly percentage at 100% when exceeding target', () => {
    const today = '2026-12-11';
    const dates = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'];
    const progress = calculateWeeklyProgress(dates, today, 3);
    expect(progress).toEqual({
      completed: 4,
      target: 3,
      percentage: 100,
    });
  });

  it('computes 30-day completion rate relative to target days per week', () => {
    const today = '2026-12-30';
    const dates = Array.from({ length: 15 }, (_, idx) => addDays(today, -idx));
    expect(calculateCompletionRate(dates, today, 7, 30)).toBe(50);
  });
});

describe('streakService — heatmap, weekday, and category stats', () => {
  it('builds an 84-day heatmap with correct intensity levels 0..4', () => {
    const today = '2026-12-08';
    const logsByDate = new Map<string, number>([
      ['2026-12-05', 1], // 1/4 = 0.25 -> level 1
      ['2026-12-06', 2], // 2/4 = 0.50 -> level 2
      ['2026-12-07', 3], // 3/4 = 0.75 -> level 3
      ['2026-12-08', 4], // 4/4 = 1.00 -> level 4
    ]);

    const heatmap = buildHeatmap(4, logsByDate, today, 84);
    expect(heatmap).toHaveLength(84);
    expect(heatmap[heatmap.length - 1]).toEqual({
      date: '2026-12-08',
      count: 4,
      totalHabits: 4,
      level: 4,
    });
    expect(heatmap[heatmap.length - 2]?.level).toBe(3);
    expect(heatmap[heatmap.length - 3]?.level).toBe(2);
    expect(heatmap[heatmap.length - 4]?.level).toBe(1);
    expect(heatmap[heatmap.length - 5]?.level).toBe(0);
  });

  it('aggregates weekday breakdown Mon..Sun', () => {
    const today = '2026-12-08'; // Tuesday (index 1)
    const logs = [{ completed_date: '2026-12-07' }, { completed_date: '2026-12-08' }];
    const stats = buildWeekdayStats(logs, 1, today, 7);
    expect(stats).toHaveLength(7);
    expect(stats[0]).toMatchObject({ label: 'Пн', count: 1, rate: 100 });
    expect(stats[1]).toMatchObject({ label: 'Вт', count: 1, rate: 100 });
    expect(stats[2]).toMatchObject({ label: 'Ср', count: 0, rate: 0 });
  });

  it('aggregates category stats over last 30 days', () => {
    const today = '2026-12-08';
    const habits: HabitRow[] = [
      {
        id: 'h1',
        user_id: 'u1',
        title: 'Бег',
        description: '',
        category: 'sport',
        color: '#10b981',
        icon: 'flame',
        target_days_per_week: 7,
        archived_at: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: 'h2',
        user_id: 'u1',
        title: 'Чтение',
        description: '',
        category: 'learning',
        color: '#3b82f6',
        icon: 'book',
        target_days_per_week: 7,
        archived_at: null,
        created_at: '',
        updated_at: '',
      },
    ];
    const map = new Map<string, string[]>([
      ['h1', ['2026-12-06', '2026-12-07', '2026-12-08']],
      ['h2', ['2026-12-08']],
    ]);

    const categoryStats = buildCategoryStats(habits, map, today, 30);
    expect(categoryStats).toHaveLength(2);
    expect(categoryStats[0]).toMatchObject({
      category: 'sport',
      habitCount: 1,
      completionsLast30Days: 3,
      rate: 10,
    });
    expect(categoryStats[1]).toMatchObject({
      category: 'learning',
      habitCount: 1,
      completionsLast30Days: 1,
      rate: 3,
    });
  });
});
