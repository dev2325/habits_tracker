import { Check, Flame, Pencil, Trash2, Trophy } from 'lucide-react';
import { CATEGORY_LABELS, type Habit } from '../types';
import { formatRuDate, getCurrentWeekDays, getLocalToday } from '../utils/dates';
import { HabitIcon } from './HabitIcon';

interface HabitCardProps {
  habit: Habit;
  today?: string;
  busy?: boolean;
  onToggleDate: (habitId: string, date: string) => void;
  onEdit: (habit: Habit) => void;
  onDelete: (habit: Habit) => void;
}

export function HabitCard({
  habit,
  today = getLocalToday(),
  busy = false,
  onToggleDate,
  onEdit,
  onDelete,
}: HabitCardProps) {
  const weekDays = getCurrentWeekDays(today);
  const completedSet = new Set(habit.completedDates);

  return (
    <article
      className={`habit-card ${habit.completedToday ? 'is-completed' : ''}`}
      style={{ '--habit-color': habit.color } as React.CSSProperties}
    >
      <div className="habit-card-accent" aria-hidden="true" />

      <div className="habit-card-top">
        <div className="habit-card-main">
          <button
            type="button"
            className={`today-check-btn ${habit.completedToday ? 'checked' : ''}`}
            onClick={() => onToggleDate(habit.id, today)}
            disabled={busy}
            aria-pressed={habit.completedToday}
            aria-label={
              habit.completedToday
                ? `Снять отметку за сегодня для «${habit.title}»`
                : `Отметить сегодня «${habit.title}»`
            }
          >
            <Check size={18} strokeWidth={2.75} />
          </button>

          <div className="habit-icon-box" aria-hidden="true">
            <HabitIcon name={habit.icon} size={18} />
          </div>

          <div className="habit-info">
            <div className="habit-title-row">
              <h3 className="habit-title">{habit.title}</h3>
              <span className="category-badge">{CATEGORY_LABELS[habit.category]}</span>
            </div>
            {habit.description && <p className="habit-description">{habit.description}</p>}
          </div>
        </div>

        <div className="habit-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() => onEdit(habit)}
            aria-label={`Редактировать «${habit.title}»`}
            title="Редактировать"
          >
            <Pencil size={16} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            onClick={() => onDelete(habit)}
            aria-label={`Удалить «${habit.title}»`}
            title="Удалить"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      <div className="habit-card-metrics">
        <div className="streak-pills">
          <span className="streak-pill" title="Текущая серия дней">
            <Flame size={14} />
            <strong>{habit.currentStreak}</strong> дн. серия
          </span>
          <span className="streak-pill streak-pill-muted" title="Лучшая серия за всё время">
            <Trophy size={14} />
            Рекорд: <strong>{habit.bestStreak}</strong>
          </span>
        </div>

        <div className="weekly-goal">
          <div className="weekly-goal-text">
            <span>Цель на неделю</span>
            <strong>
              {habit.weeklyProgress.completed} / {habit.weeklyProgress.target} дн.
            </strong>
          </div>
          <div className="progress-track" aria-hidden="true">
            <div
              className="progress-fill"
              style={{ width: `${habit.weeklyProgress.percentage}%` }}
            />
          </div>
        </div>
      </div>

      <div className="week-strip" role="group" aria-label={`Текущая неделя для «${habit.title}»`}>
        {weekDays.map((day) => {
          const isDone = completedSet.has(day.date);
          const statusLabel = day.isFuture
            ? 'будущий день'
            : isDone
              ? 'выполнено'
              : 'не выполнено';
          return (
            <button
              key={day.date}
              type="button"
              disabled={busy || day.isFuture}
              className={`day-chip ${isDone ? 'done' : ''} ${day.isToday ? 'today' : ''} ${day.isFuture ? 'future' : ''}`}
              onClick={() => onToggleDate(habit.id, day.date)}
              aria-pressed={isDone}
              aria-label={`${habit.title}: ${formatRuDate(day.date)} — ${statusLabel}`}
              title={`${formatRuDate(day.date)} (${statusLabel})`}
            >
              <span className="day-chip-weekday">{day.weekday}</span>
              <span className="day-chip-dot">
                {isDone ? <Check size={13} strokeWidth={3} /> : day.dayNumber}
              </span>
            </button>
          );
        })}
      </div>
    </article>
  );
}
