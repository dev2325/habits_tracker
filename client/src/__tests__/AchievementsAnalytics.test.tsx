import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../api/client';
import { AchievementsAnalytics } from '../components/AchievementsAnalytics';
import type { AchievementsResponse, HeatmapDay } from '../types';
import { addLocalDays } from '../utils/dates';

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      exportHabitsCsv: vi.fn(),
    },
  };
});

function makeMockAchievementsData(today = '2026-12-08'): AchievementsResponse {
  const monthlyHeatmap: HeatmapDay[] = Array.from({ length: 30 }, (_, idx) => {
    const date = addLocalDays(today, -(29 - idx));
    const count = idx === 29 ? 2 : idx % 4 === 0 ? 1 : 0;
    const level: 0 | 1 | 2 | 3 | 4 = count === 2 ? 4 : count === 1 ? 2 : 0;
    return { date, count, totalHabits: 2, level };
  });

  return {
    achievements: [
      {
        code: 'first_habit',
        title: 'Первый шаг',
        description: 'Создайте первую привычку',
        icon: 'sparkles',
        unlocked: true,
        unlockedAt: '2026-12-01T09:15:00.000Z',
        progress: 1,
        target: 1,
        percentage: 100,
      },
      {
        code: 'first_checkin',
        title: 'Начало положено',
        description: 'Отметьте первое выполнение привычки',
        icon: 'check-circle',
        unlocked: true,
        unlockedAt: '2026-12-02T18:00:00.000Z',
        progress: 1,
        target: 1,
        percentage: 100,
      },
      {
        code: 'streak_7',
        title: 'Неделя силы',
        description: 'Поддерживайте серию 7 дней подряд',
        icon: 'flame',
        unlocked: false,
        unlockedAt: null,
        progress: 4,
        target: 7,
        percentage: 57,
      },
      {
        code: 'completions_50',
        title: 'Мастер дисциплины',
        description: 'Сделайте 50 отметок выполнения',
        icon: 'trophy',
        unlocked: false,
        unlockedAt: null,
        progress: 15,
        target: 50,
        percentage: 30,
      },
    ],
    summary: {
      unlockedCount: 2,
      totalCount: 4,
      completionPercentage: 50,
    },
    monthlyHeatmap,
  };
}

describe('AchievementsAnalytics', () => {
  const today = '2026-12-08';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders summary progress, 30 monthly heatmap cells, and unlocked/locked cards with progress bars', async () => {
    const user = userEvent.setup();
    const data = makeMockAchievementsData(today);

    render(<AchievementsAnalytics data={data} today={today} />);

    // Summary panel
    expect(screen.getByText('Открыто 2 из 4 достижений')).toBeInTheDocument();
    expect(screen.getByText('2 / 4 (50%)')).toBeInTheDocument();
    const overallBar = screen.getByRole('progressbar', {
      name: 'Общий прогресс достижений',
    });
    expect(overallBar).toHaveAttribute('aria-valuenow', '50');

    // 30-day monthly heatmap
    const cells = screen.getAllByTestId('monthly-heatmap-cell');
    expect(cells).toHaveLength(30);
    await user.hover(cells[29]);
    expect(screen.getByText(/8 дек 2026/i)).toBeInTheDocument();

    // Unlocked card checks
    const unlockedCard = screen.getByTestId('achievement-card-first_habit');
    expect(within(unlockedCard).getByText('Первый шаг')).toBeInTheDocument();
    expect(within(unlockedCard).getByText('Получено')).toBeInTheDocument();
    expect(within(unlockedCard).getByText(/1 дек 2026/i)).toBeInTheDocument();
    expect(within(unlockedCard).getByText('1 / 1 (100%)')).toBeInTheDocument();
    expect(within(unlockedCard).getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '100',
    );

    // Locked card checks
    const lockedCard = screen.getByTestId('achievement-card-streak_7');
    expect(within(lockedCard).getByText('Неделя силы')).toBeInTheDocument();
    expect(within(lockedCard).getByText('Заблокировано')).toBeInTheDocument();
    expect(within(lockedCard).getByText('4 / 7 (57%)')).toBeInTheDocument();
    expect(within(lockedCard).getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '57',
    );
  });

  it('filters achievements by Полученные, Заблокированные, and Все', async () => {
    const user = userEvent.setup();
    const data = makeMockAchievementsData(today);

    render(<AchievementsAnalytics data={data} today={today} />);

    const filterGroup = screen.getByRole('group', { name: 'Фильтр достижений' });
    expect(screen.getAllByTestId(/^achievement-card-/)).toHaveLength(4);

    // Filter: Полученные
    await user.click(within(filterGroup).getByRole('button', { name: 'Полученные' }));
    expect(screen.getAllByTestId(/^achievement-card-/)).toHaveLength(2);
    expect(screen.getByTestId('achievement-card-first_habit')).toBeInTheDocument();
    expect(screen.getByTestId('achievement-card-first_checkin')).toBeInTheDocument();
    expect(screen.queryByTestId('achievement-card-streak_7')).not.toBeInTheDocument();

    // Filter: Заблокированные
    await user.click(
      within(filterGroup).getByRole('button', { name: 'Заблокированные' }),
    );
    expect(screen.getAllByTestId(/^achievement-card-/)).toHaveLength(2);
    expect(screen.getByTestId('achievement-card-streak_7')).toBeInTheDocument();
    expect(screen.getByTestId('achievement-card-completions_50')).toBeInTheDocument();
    expect(screen.queryByTestId('achievement-card-first_habit')).not.toBeInTheDocument();

    // Filter: Все
    await user.click(within(filterGroup).getByRole('button', { name: 'Все' }));
    expect(screen.getAllByTestId(/^achievement-card-/)).toHaveLength(4);
  });

  it('triggers CSV export when clicking Скачать CSV-отчёт and displays alert on failure', async () => {
    const user = userEvent.setup();
    const data = makeMockAchievementsData(today);

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectUrlMock = vi.fn(() => 'blob:http://localhost/mock-csv');
    const revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlMock,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlMock,
    });

    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click');

    try {
      vi.mocked(apiClient.exportHabitsCsv).mockResolvedValueOnce({
        csvText: 'completed_date,habit_id,habit_title\n2026-12-08,h-1,Зарядка\n',
        filename: 'habits-export-2026-12-08.csv',
      });

      render(<AchievementsAnalytics data={data} today={today} />);

      const exportBtn = screen.getByRole('button', { name: 'Скачать CSV-отчёт' });
      await user.click(exportBtn);

      await waitFor(() => {
        expect(apiClient.exportHabitsCsv).toHaveBeenCalledWith(today);
      });
      expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:http://localhost/mock-csv');

      // Now simulate an export error
      vi.mocked(apiClient.exportHabitsCsv).mockRejectedValueOnce(
        new Error('Ошибка сети при выгрузке CSV'),
      );

      await user.click(screen.getByRole('button', { name: 'Скачать CSV-отчёт' }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Ошибка сети при выгрузке CSV');
    } finally {
      anchorClickSpy.mockRestore();
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        writable: true,
        value: originalCreateObjectURL,
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: originalRevokeObjectURL,
      });
    }
  });

  it('apiClient.exportHabitsCsv extracts filename from Content-Disposition and sends Bearer token', async () => {
    const actualClientModule =
      await vi.importActual<typeof import('../api/client')>('../api/client');
    actualClientModule.setStoredToken('jwt-test-123');

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('completed_date,habit_id\n2026-12-08,h-1\n', {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="habits-export-2026-12-08.csv"',
        },
      }),
    );

    const result = await actualClientModule.apiClient.exportHabitsCsv('2026-12-08');
    expect(result.filename).toBe('habits-export-2026-12-08.csv');
    expect(result.csvText).toContain('completed_date,habit_id');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    expect(calledUrl).toBe('/api/export?today=2026-12-08');
    const headers = new Headers(calledInit?.headers);
    expect(headers.get('Authorization')).toBe('Bearer jwt-test-123');

    fetchSpy.mockRestore();
  });
});
