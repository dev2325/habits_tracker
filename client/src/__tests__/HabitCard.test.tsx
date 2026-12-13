import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HabitCard } from '../components/HabitCard';
import type { Habit } from '../types';

const TODAY = '2026-12-08';

const HABIT: Habit = {
  id: 'habit-1',
  userId: 'user-1',
  title: 'Медитация',
  description: '10 минут дыхания',
  category: 'mindfulness',
  color: '#8b5cf6',
  icon: 'leaf',
  targetDaysPerWeek: 5,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  currentStreak: 4,
  bestStreak: 9,
  completedToday: false,
  weeklyProgress: { completed: 3, target: 5, percentage: 60 },
  completedDates: ['2026-12-05', '2026-12-06', '2026-12-07'],
  totalCompletions: 20,
};

describe('HabitCard', () => {
  it('displays title, streaks, weekly progress, and toggles today and past dates', async () => {
    const user = userEvent.setup();
    const onToggleDate = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();

    render(
      <HabitCard
        habit={HABIT}
        today={TODAY}
        onToggleDate={onToggleDate}
        onEdit={onEdit}
        onDelete={onDelete}
      />,
    );

    expect(screen.getByText('Медитация')).toBeInTheDocument();
    expect(screen.getByText('Осознанность')).toBeInTheDocument();
    expect(screen.getByText('3 / 5 дн.')).toBeInTheDocument();
    expect(screen.getByText(/дн\. серия/i)).toHaveTextContent('4 дн. серия');
    expect(screen.getByText(/Рекорд:/i)).toHaveTextContent('Рекорд: 9');

    // Toggle today button
    await user.click(screen.getByRole('button', { name: 'Отметить сегодня «Медитация»' }));
    expect(onToggleDate).toHaveBeenCalledWith('habit-1', TODAY);

    // Toggle a previous day in 7-day strip (Dec 6)
    await user.click(screen.getByRole('button', { name: /6 дек 2026/i }));
    expect(onToggleDate).toHaveBeenCalledWith('habit-1', '2026-12-06');

    // Edit & Delete callbacks
    await user.click(screen.getByRole('button', { name: 'Редактировать «Медитация»' }));
    expect(onEdit).toHaveBeenCalledWith(HABIT);

    await user.click(screen.getByRole('button', { name: 'Удалить «Медитация»' }));
    expect(onDelete).toHaveBeenCalledWith(HABIT);
  });

  it('renders archive button for active habit and calls onArchive', async () => {
    const user = userEvent.setup();
    const onArchive = vi.fn();

    render(
      <HabitCard
        habit={HABIT}
        today={TODAY}
        onToggleDate={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onArchive={onArchive}
      />,
    );

    expect(screen.queryByText('В архиве')).not.toBeInTheDocument();

    const archiveBtn = screen.getByRole('button', { name: 'Архивировать «Медитация»' });
    await user.click(archiveBtn);
    expect(onArchive).toHaveBeenCalledWith(HABIT);
  });

  it('renders archived badge, disables check-in and 7-day buttons, and calls onRestore', async () => {
    const user = userEvent.setup();
    const onToggleDate = vi.fn();
    const onRestore = vi.fn();
    const archivedHabit: Habit = {
      ...HABIT,
      isArchived: true,
      archivedAt: '2026-12-08T10:00:00.000Z',
    };

    const { container } = render(
      <HabitCard
        habit={archivedHabit}
        today={TODAY}
        onToggleDate={onToggleDate}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onArchive={vi.fn()}
        onRestore={onRestore}
      />,
    );

    expect(container.querySelector('.habit-card')).toHaveClass('is-archived');
    expect(screen.getByText('В архиве')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Архивировать «Медитация»' }),
    ).not.toBeInTheDocument();

    // Today check-in button is disabled
    const todayBtn = screen.getByRole('button', { name: 'Отметить сегодня «Медитация»' });
    expect(todayBtn).toBeDisabled();

    // All 7 day buttons in week-strip are disabled
    const weekStrip = screen.getByRole('group', { name: 'Последние 7 дней для «Медитация»' });
    const dayButtons = weekStrip.querySelectorAll('button');
    expect(dayButtons).toHaveLength(7);
    dayButtons.forEach((btn) => {
      expect(btn).toBeDisabled();
    });

    // Restore button is enabled and triggers onRestore
    const restoreBtn = screen.getByRole('button', { name: 'Восстановить «Медитация»' });
    expect(restoreBtn).toBeEnabled();
    await user.click(restoreBtn);
    expect(onRestore).toHaveBeenCalledWith(archivedHabit);
    expect(onToggleDate).not.toHaveBeenCalled();
  });
});
