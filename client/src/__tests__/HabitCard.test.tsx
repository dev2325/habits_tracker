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

    // Week strip starts on Monday (7 дек) and ends on Sunday (13 дек)
    const weekGroup = screen.getByRole('group', { name: 'Текущая неделя для «Медитация»' });
    const weekdayLabels = Array.from(weekGroup.querySelectorAll('.day-chip-weekday')).map(
      (el) => el.textContent,
    );
    expect(weekdayLabels).toEqual(['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']);

    // Toggle today button
    await user.click(screen.getByRole('button', { name: 'Отметить сегодня «Медитация»' }));
    expect(onToggleDate).toHaveBeenCalledWith('habit-1', TODAY);

    // Toggle Monday (Dec 7) in current week strip
    await user.click(screen.getByRole('button', { name: /7 дек 2026/i }));
    expect(onToggleDate).toHaveBeenCalledWith('habit-1', '2026-12-07');

    // Future day in current week (Wednesday Dec 9) is disabled
    const futureBtn = screen.getByRole('button', { name: /9 дек 2026/i });
    expect(futureBtn).toBeDisabled();

    // Edit & Delete callbacks
    await user.click(screen.getByRole('button', { name: 'Редактировать «Медитация»' }));
    expect(onEdit).toHaveBeenCalledWith(HABIT);

    await user.click(screen.getByRole('button', { name: 'Удалить «Медитация»' }));
    expect(onDelete).toHaveBeenCalledWith(HABIT);
  });
});
