import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { StatsDashboard } from '../components/StatsDashboard';
import type { HeatmapDay, StatsOverview } from '../types';
import { addLocalDays } from '../utils/dates';

function makeMockStats(): StatsOverview {
  const today = '2026-12-08';
  const heatmap: HeatmapDay[] = Array.from({ length: 84 }, (_, idx) => {
    const date = addLocalDays(today, -(83 - idx));
    const count = idx === 83 ? 2 : idx % 5 === 0 ? 1 : 0;
    const level: 0 | 1 | 2 | 3 | 4 = count === 2 ? 4 : count === 1 ? 2 : 0;
    return { date, count, totalHabits: 2, level };
  });

  return {
    kpi: {
      totalHabits: 2,
      completedToday: 2,
      todayRate: 100,
      weeklyRate: 75,
      bestStreak: 12,
      totalCompletions: 48,
    },
    heatmap,
    weekdayBreakdown: [
      { dayIndex: 0, label: 'Пн', count: 8, rate: 67 },
      { dayIndex: 1, label: 'Вт', count: 10, rate: 83 },
      { dayIndex: 2, label: 'Ср', count: 6, rate: 50 },
      { dayIndex: 3, label: 'Чт', count: 7, rate: 58 },
      { dayIndex: 4, label: 'Пт', count: 9, rate: 75 },
      { dayIndex: 5, label: 'Сб', count: 4, rate: 33 },
      { dayIndex: 6, label: 'Вс', count: 4, rate: 33 },
    ],
    categoryBreakdown: [
      { category: 'health', habitCount: 1, completionsLast30Days: 24, rate: 80 },
      { category: 'learning', habitCount: 1, completionsLast30Days: 18, rate: 60 },
    ],
    habitRankings: [
      {
        id: 'h1',
        title: 'Вода 2л',
        category: 'health',
        color: '#10b981',
        icon: 'droplets',
        currentStreak: 6,
        bestStreak: 12,
        completionRate30Days: 80,
        totalCompletions: 30,
      },
      {
        id: 'h2',
        title: 'Английский',
        category: 'learning',
        color: '#3b82f6',
        icon: 'book',
        currentStreak: 3,
        bestStreak: 7,
        completionRate30Days: 60,
        totalCompletions: 18,
      },
    ],
  };
}

describe('StatsDashboard', () => {
  it('renders KPI cards, 84-day heatmap, weekday chart, categories, and rankings', async () => {
    const user = userEvent.setup();
    const stats = makeMockStats();

    render(<StatsDashboard stats={stats} />);

    // KPI values
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByText('100% выполнено')).toBeInTheDocument();
    expect(screen.getByText('12 дн.')).toBeInTheDocument();
    expect(screen.getByText('48')).toBeInTheDocument();

    // 84 heatmap cells
    const cells = screen.getAllByTestId('heatmap-cell');
    expect(cells).toHaveLength(84);

    // Hovering last cell updates live footer summary
    await user.hover(cells[83]);
    expect(screen.getByText(/8 дек 2026/i)).toBeInTheDocument();

    // Weekday chart SVG
    expect(
      screen.getByRole('img', { name: 'График выполнения привычек по дням недели' }),
    ).toBeInTheDocument();

    // Category breakdown & rankings
    expect(screen.getByText('Здоровье')).toBeInTheDocument();
    expect(screen.getByText('Обучение')).toBeInTheDocument();
    expect(screen.getByText('Вода 2л')).toBeInTheDocument();
    expect(screen.getByText('Английский')).toBeInTheDocument();
  });
});
