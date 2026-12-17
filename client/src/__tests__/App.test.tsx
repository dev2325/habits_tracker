import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { apiClient, setAccessToken } from '../api/client';
import {
  authMock,
  emitRealtimeChange,
  makeSession,
  realtimeMock,
  resetSupabaseMock,
} from './supabaseMock';
import type { AchievementsResponse, Habit, StatsOverview, User } from '../types';
import { addLocalDays, getLocalToday } from '../utils/dates';

vi.mock('../api/supabase', async () => (await import('./supabaseMock')).supabaseModule);

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    apiClient: {
      me: vi.fn(),
      getHabits: vi.fn(),
      createHabit: vi.fn(),
      updateHabit: vi.fn(),
      deleteHabit: vi.fn(),
      archiveHabit: vi.fn(),
      restoreHabit: vi.fn(),
      toggleHabit: vi.fn(),
      getStatsOverview: vi.fn(),
      getAchievements: vi.fn(),
      exportHabitsCsv: vi.fn(),
    },
  };
});

const MOCK_USER: User = {
  id: 'u-1',
  name: 'Елена',
  email: 'elena@example.com',
  createdAt: '2026-12-01T00:00:00Z',
};

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: 'h-1',
    userId: 'u-1',
    title: 'Утренняя зарядка',
    description: '15 минут разминки',
    category: 'sport',
    color: '#10b981',
    icon: 'flame',
    targetDaysPerWeek: 5,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    currentStreak: 2,
    bestStreak: 4,
    completedToday: false,
    weeklyProgress: { completed: 2, target: 5, percentage: 40 },
    completedDates: [],
    totalCompletions: 6,
    ...overrides,
  };
}

function makeStats(today: string): StatsOverview {
  return {
    kpi: {
      totalHabits: 1,
      completedToday: 1,
      todayRate: 100,
      weeklyRate: 60,
      bestStreak: 4,
      totalCompletions: 7,
    },
    heatmap: Array.from({ length: 84 }, (_, idx) => ({
      date: addLocalDays(today, -(83 - idx)),
      count: idx === 83 ? 1 : 0,
      totalHabits: 1,
      level: idx === 83 ? 4 : 0,
    })),
    weekdayBreakdown: [
      { dayIndex: 0, label: 'Пн', count: 2, rate: 50 },
      { dayIndex: 1, label: 'Вт', count: 3, rate: 75 },
      { dayIndex: 2, label: 'Ср', count: 1, rate: 25 },
      { dayIndex: 3, label: 'Чт', count: 1, rate: 25 },
      { dayIndex: 4, label: 'Пт', count: 0, rate: 0 },
      { dayIndex: 5, label: 'Сб', count: 0, rate: 0 },
      { dayIndex: 6, label: 'Вс', count: 0, rate: 0 },
    ],
    categoryBreakdown: [
      { category: 'sport', habitCount: 1, completionsLast30Days: 7, rate: 33 },
    ],
    habitRankings: [
      {
        id: 'h-1',
        title: 'Утренняя зарядка',
        category: 'sport',
        color: '#10b981',
        icon: 'flame',
        currentStreak: 3,
        bestStreak: 4,
        completionRate30Days: 33,
        totalCompletions: 7,
      },
    ],
  };
}

function makeAchievements(today: string): AchievementsResponse {
  return {
    achievements: [
      {
        code: 'first_habit',
        title: 'Первый шаг',
        description: 'Создайте свою первую привычку',
        icon: 'sparkles',
        unlocked: true,
        unlockedAt: '2026-12-01T10:00:00Z',
        progress: 1,
        target: 1,
        percentage: 100,
      },
      {
        code: 'streak_7',
        title: 'Неделя без пропусков',
        description: 'Достигните серии в 7 дней подряд',
        icon: 'trophy',
        unlocked: false,
        unlockedAt: null,
        progress: 3,
        target: 7,
        percentage: 43,
      },
    ],
    summary: {
      unlockedCount: 1,
      totalCount: 8,
      completionPercentage: 13,
    },
    monthlyHeatmap: Array.from({ length: 30 }, (_, idx) => ({
      date: addLocalDays(today, -(29 - idx)),
      count: idx === 29 ? 1 : 0,
      totalHabits: 1,
      level: idx === 29 ? 4 : 0,
    })),
  };
}

describe('App — authenticated user flow', () => {
  const today = getLocalToday();

  beforeEach(() => {
    vi.clearAllMocks();
    setAccessToken(null);
    resetSupabaseMock(makeSession());
    vi.mocked(apiClient.me).mockResolvedValue({ user: MOCK_USER });
    vi.mocked(apiClient.getHabits).mockResolvedValue([makeHabit()]);
    vi.mocked(apiClient.getStatsOverview).mockResolvedValue(makeStats(today));
    vi.mocked(apiClient.getAchievements).mockResolvedValue(makeAchievements(today));
  });

  it('loads habits, toggles completion, creates a new habit, views stats, and logs out', async () => {
    const user = userEvent.setup();

    vi.mocked(apiClient.toggleHabit).mockResolvedValue({
      completed: true,
      date: today,
      habit: makeHabit({
        completedToday: true,
        currentStreak: 3,
        completedDates: [today],
        weeklyProgress: { completed: 3, target: 5, percentage: 60 },
      }),
    });

    vi.mocked(apiClient.createHabit).mockResolvedValue(
      makeHabit({
        id: 'h-2',
        title: 'Пить воду',
        category: 'health',
        targetDaysPerWeek: 7,
        completedToday: false,
      }),
    );

    render(<App />);

    // Waits for habits to load
    expect(await screen.findByText('Утренняя зарядка')).toBeInTheDocument();
    expect(screen.getByText('Выполнено сегодня: 0 из 1')).toBeInTheDocument();

    // Toggle completion for today
    await user.click(screen.getByRole('button', { name: 'Отметить сегодня «Утренняя зарядка»' }));
    await waitFor(() => {
      expect(screen.getByText('Все привычки на сегодня выполнены!')).toBeInTheDocument();
    });

    // Create new habit via modal
    await user.click(screen.getByRole('button', { name: 'Новая привычка' }));
    await user.type(screen.getByLabelText(/Название/i), 'Пить воду');
    await user.click(screen.getByRole('button', { name: 'Создать привычку' }));

    expect(await screen.findByText('Пить воду')).toBeInTheDocument();

    // Switch to Achievements & Analytics tab
    await user.click(screen.getByRole('button', { name: 'Достижения и Аналитика' }));
    expect(screen.getByText('Открыто 1 из 8 достижений')).toBeInTheDocument();
    expect(screen.getAllByTestId('monthly-heatmap-cell')).toHaveLength(30);
    expect(screen.getByTestId('achievement-card-first_habit')).toBeInTheDocument();

    // Switch to Stats tab
    await user.click(screen.getByRole('button', { name: 'Статистика' }));
    expect(screen.getByText('Карта активности')).toBeInTheDocument();
    expect(screen.getAllByTestId('heatmap-cell')).toHaveLength(84);

    // Log out -> returns to AuthForm
    await user.click(screen.getByRole('button', { name: 'Выйти из аккаунта' }));
    expect(screen.getByRole('button', { name: 'Войти в аккаунт' })).toBeInTheDocument();
    expect(authMock.signOut).toHaveBeenCalledTimes(1);
  });

  it('archives a habit, switches to Archive (1), restores back to Active (1), and recalculates daily banner', async () => {
    const user = userEvent.setup();

    const activeHabit = makeHabit({
      id: 'h-1',
      title: 'Утренняя зарядка',
      completedToday: false,
      isArchived: false,
      archivedAt: null,
    });
    const archivedHabit = makeHabit({
      id: 'h-1',
      title: 'Утренняя зарядка',
      completedToday: false,
      isArchived: true,
      archivedAt: '2026-12-08T12:00:00.000Z',
    });

    vi.mocked(apiClient.getHabits).mockResolvedValue([activeHabit]);
    vi.mocked(apiClient.archiveHabit).mockResolvedValue(archivedHabit);
    vi.mocked(apiClient.restoreHabit).mockResolvedValue(activeHabit);

    render(<App />);

    expect(await screen.findByText('Утренняя зарядка')).toBeInTheDocument();
    expect(screen.getByText('Выполнено сегодня: 0 из 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Активные (1)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Архив (0)' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // Archive the habit
    await user.click(screen.getByRole('button', { name: 'Архивировать «Утренняя зарядка»' }));

    await waitFor(() => {
      expect(screen.getByText('Все привычки находятся в архиве')).toBeInTheDocument();
    });
    expect(apiClient.archiveHabit).toHaveBeenCalledWith('h-1', today);
    expect(screen.queryByText('Дневной прогресс')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Активные (0)' })).toBeInTheDocument();

    // Switch to Archive (1)
    const archiveTabBtn = screen.getByRole('button', { name: 'Архив (1)' });
    await user.click(archiveTabBtn);
    expect(archiveTabBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Утренняя зарядка')).toBeInTheDocument();
    expect(screen.getByText('В архиве')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Отметить сегодня «Утренняя зарядка»' }),
    ).toBeDisabled();

    // Restore habit back to Active (1)
    await user.click(screen.getByRole('button', { name: 'Восстановить «Утренняя зарядка»' }));

    await waitFor(() => {
      expect(screen.getByText('Архив пуст')).toBeInTheDocument();
    });
    expect(apiClient.restoreHabit).toHaveBeenCalledWith('h-1', today);
    expect(screen.getByText('Выполнено сегодня: 0 из 1')).toBeInTheDocument();

    // Switch back to Active (1)
    const activeTabBtn = screen.getByRole('button', { name: 'Активные (1)' });
    await user.click(activeTabBtn);
    expect(activeTabBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Утренняя зарядка')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Отметить сегодня «Утренняя зарядка»' }),
    ).toBeEnabled();
  });

  it('recalculates daily progress strictly from active habits when one of multiple habits is archived', async () => {
    const user = userEvent.setup();

    const completedHabit = makeHabit({
      id: 'h-done',
      title: 'Вода 2 литра',
      category: 'health',
      completedToday: true,
      isArchived: false,
    });
    const pendingHabit = makeHabit({
      id: 'h-pending',
      title: 'Вечерняя пробежка',
      category: 'sport',
      completedToday: false,
      isArchived: false,
    });

    vi.mocked(apiClient.getHabits).mockResolvedValue([completedHabit, pendingHabit]);
    vi.mocked(apiClient.archiveHabit).mockResolvedValue({
      ...pendingHabit,
      isArchived: true,
      archivedAt: '2026-12-08T18:00:00.000Z',
    });

    render(<App />);

    expect(await screen.findByText('Вечерняя пробежка')).toBeInTheDocument();
    expect(screen.getByText('Выполнено сегодня: 1 из 2')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Архивировать «Вечерняя пробежка»' }));

    await waitFor(() => {
      expect(screen.getByText('Все привычки на сегодня выполнены!')).toBeInTheDocument();
    });
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Активные (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Архив (1)' })).toBeInTheDocument();
  });

  it('subscribes to Supabase Realtime changes on habit_logs/habits, refreshes data, and cleans up channel on unmount', async () => {
    const updatedHabit = makeHabit({
      id: 'h-1',
      title: 'Утренняя зарядка',
      completedToday: true,
      currentStreak: 5,
    });

    const { unmount } = render(<App />);

    expect(await screen.findByText('Утренняя зарядка')).toBeInTheDocument();
    expect(realtimeMock.channel).toHaveBeenCalledWith('habit-changes-u-1');
    expect(apiClient.getHabits).toHaveBeenCalledTimes(1);

    vi.mocked(apiClient.getHabits).mockResolvedValueOnce([updatedHabit]);
    emitRealtimeChange('habit_logs', { eventType: 'INSERT' });

    await waitFor(() => {
      expect(apiClient.getHabits).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText('Все привычки на сегодня выполнены!')).toBeInTheDocument();

    unmount();
    expect(realtimeMock.removeChannel).toHaveBeenCalledTimes(1);
  });
});
