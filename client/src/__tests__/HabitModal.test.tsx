import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HabitModal } from '../components/HabitModal';
import type { Habit } from '../types';

const SAMPLE_HABIT: Habit = {
  id: 'h-1',
  userId: 'u-1',
  title: 'Утренняя пробежка',
  description: '3 км в парке',
  category: 'sport',
  color: '#f97316',
  icon: 'flame',
  targetDaysPerWeek: 4,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  currentStreak: 2,
  bestStreak: 5,
  completedToday: false,
  weeklyProgress: { completed: 2, target: 4, percentage: 50 },
  completedDates: ['2026-12-07'],
  totalCompletions: 10,
};

describe('HabitModal', () => {
  it('validates empty title and submits created habit with selected options', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    render(<HabitModal open editingHabit={null} onClose={onClose} onSubmit={onSubmit} />);

    // Empty title validation
    await user.click(screen.getByRole('button', { name: 'Создать привычку' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Введите название привычки');
    expect(onSubmit).not.toHaveBeenCalled();

    // Fill fields
    await user.type(screen.getByLabelText(/Название/i), 'Чтение книг');
    await user.type(screen.getByLabelText(/Описание/i), '20 страниц перед сном');
    await user.selectOptions(screen.getByLabelText('Категория'), 'learning');
    await user.click(screen.getByRole('button', { name: '5' }));
    await user.click(screen.getByRole('button', { name: 'Цвет: Синий' }));
    await user.click(screen.getByRole('button', { name: 'Иконка: Чтение' }));

    await user.click(screen.getByRole('button', { name: 'Создать привычку' }));

    expect(onSubmit).toHaveBeenCalledWith({
      title: 'Чтение книг',
      description: '20 страниц перед сном',
      category: 'learning',
      color: '#3b82f6',
      icon: 'book',
      targetDaysPerWeek: 5,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('prefills fields in edit mode and saves changes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    render(<HabitModal open editingHabit={SAMPLE_HABIT} onClose={onClose} onSubmit={onSubmit} />);

    expect(screen.getByRole('heading', { name: 'Редактировать привычку' })).toBeInTheDocument();
    const titleInput = screen.getByLabelText(/Название/i) as HTMLInputElement;
    expect(titleInput.value).toBe('Утренняя пробежка');

    await user.clear(titleInput);
    await user.type(titleInput, 'Пробежка 5 км');
    await user.click(screen.getByRole('button', { name: 'Сохранить изменения' }));

    expect(onSubmit).toHaveBeenCalledWith({
      title: 'Пробежка 5 км',
      description: '3 км в парке',
      category: 'sport',
      color: '#f97316',
      icon: 'flame',
      targetDaysPerWeek: 4,
    });
  });
});
