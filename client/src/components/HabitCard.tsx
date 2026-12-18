import {
  Archive,
  ArchiveRestore,
  Check,
  Flame,
  Pencil,
  Save,
  StickyNote,
  Trash2,
  Trophy,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { fetchHabitLogForDate, saveHabitNote } from '../api/habitNotes';
import { CATEGORY_LABELS, type Habit } from '../types';
import { formatRuDate, getLast7Days, getLocalToday } from '../utils/dates';
import { HabitIcon } from './HabitIcon';

interface HabitCardProps {
  habit: Habit;
  today?: string;
  busy?: boolean;
  onToggleDate: (habitId: string, date: string) => void;
  onEdit: (habit: Habit) => void;
  onDelete: (habit: Habit) => void;
  onArchive?: (habit: Habit) => void;
  onRestore?: (habit: Habit) => void;
}

export function HabitCard({
  habit,
  today = getLocalToday(),
  busy = false,
  onToggleDate,
  onEdit,
  onDelete,
  onArchive,
  onRestore,
}: HabitCardProps) {
  const recentDays = useMemo(() => getLast7Days(today), [today]);
  const completedSet = useMemo(() => new Set(habit.completedDates), [habit.completedDates]);
  const completedRecentDays = useMemo(
    () => recentDays.filter((d) => completedSet.has(d.date)).reverse(),
    [recentDays, completedSet],
  );
  const isArchived = Boolean(habit.isArchived);

  const [noteOpen, setNoteOpen] = useState(false);
  const [selectedNoteDate, setSelectedNoteDate] = useState<string>(() =>
    habit.completedToday ? today : (completedRecentDays[0]?.date ?? today),
  );
  const [activeLogId, setActiveLogId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteLoading, setNoteLoading] = useState(false);
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteSaved, setNoteSaved] = useState(false);

  useEffect(() => {
    if (completedRecentDays.length === 0) {
      setNoteOpen(false);
      return;
    }
    if (!completedSet.has(selectedNoteDate)) {
      setSelectedNoteDate(habit.completedToday ? today : completedRecentDays[0].date);
    }
  }, [completedRecentDays, completedSet, habit.completedToday, selectedNoteDate, today]);

  useEffect(() => {
    if (!noteOpen || !completedSet.has(selectedNoteDate)) return;
    let cancelled = false;

    setNoteLoading(true);
    setNoteError(null);
    setNoteSaved(false);

    fetchHabitLogForDate(habit.id, selectedNoteDate)
      .then((record) => {
        if (cancelled) return;
        setActiveLogId(record?.id ?? null);
        setNoteText(record?.note ?? '');
      })
      .catch((err) => {
        if (cancelled) return;
        setActiveLogId(null);
        setNoteError(err instanceof Error ? err.message : 'Не удалось загрузить заметку');
      })
      .finally(() => {
        if (!cancelled) setNoteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [noteOpen, habit.id, selectedNoteDate, completedSet]);

  const handleSaveNote = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = noteText.trim();
    if (!trimmed) return;

    setNoteSaving(true);
    setNoteError(null);
    setNoteSaved(false);
    try {
      let logId = activeLogId;
      if (!logId) {
        const record = await fetchHabitLogForDate(habit.id, selectedNoteDate);
        logId = record?.id ?? null;
        setActiveLogId(logId);
      }
      if (!logId) {
        throw new Error('Запись выполнения за выбранную дату не найдена');
      }
      await saveHabitNote(logId, trimmed);
      setNoteSaved(true);
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Не удалось сохранить заметку');
    } finally {
      setNoteSaving(false);
    }
  };
  const cardClasses = [
    'habit-card',
    habit.completedToday ? 'is-completed' : '',
    isArchived ? 'is-archived' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article
      className={cardClasses}
      style={{ '--habit-color': habit.color } as React.CSSProperties}
    >
      <div className="habit-card-accent" aria-hidden="true" />

      <div className="habit-card-top">
        <div className="habit-card-main">
          <button
            type="button"
            className={`today-check-btn ${habit.completedToday ? 'checked' : ''}`}
            onClick={() => onToggleDate(habit.id, today)}
            disabled={busy || isArchived}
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
              {isArchived && <span className="archived-badge">В архиве</span>}
            </div>
            {habit.description && <p className="habit-description">{habit.description}</p>}
          </div>
        </div>

        <div className="habit-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() => onEdit(habit)}
            disabled={busy}
            aria-label={`Редактировать «${habit.title}»`}
            title="Редактировать"
          >
            <Pencil size={16} />
          </button>
          {isArchived
            ? onRestore && (
                <button
                  type="button"
                  className="icon-btn icon-btn-restore"
                  onClick={() => onRestore(habit)}
                  disabled={busy}
                  aria-label={`Восстановить «${habit.title}»`}
                  title="Восстановить из архива"
                >
                  <ArchiveRestore size={16} />
                </button>
              )
            : onArchive && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onArchive(habit)}
                  disabled={busy}
                  aria-label={`Архивировать «${habit.title}»`}
                  title="В архив"
                >
                  <Archive size={16} />
                </button>
              )}
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            onClick={() => onDelete(habit)}
            disabled={busy}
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

      <div className="week-strip" role="group" aria-label={`Последние 7 дней для «${habit.title}»`}>
        {recentDays.map((day) => {
          const isDone = completedSet.has(day.date);
          return (
            <button
              key={day.date}
              type="button"
              disabled={busy || isArchived}
              className={`day-chip ${isDone ? 'done' : ''} ${day.isToday ? 'today' : ''}`}
              onClick={() => onToggleDate(habit.id, day.date)}
              aria-pressed={isDone}
              aria-label={`${habit.title}: ${formatRuDate(day.date)} — ${isDone ? 'выполнено' : 'не выполнено'}`}
              title={`${formatRuDate(day.date)} (${isDone ? 'выполнено' : 'не отмечено'})`}
            >
              <span className="day-chip-weekday">{day.weekday}</span>
              <span className="day-chip-dot">
                {isDone ? <Check size={13} strokeWidth={3} /> : day.dayNumber}
              </span>
            </button>
          );
        })}
      </div>

      {!isArchived && completedRecentDays.length > 0 && (
        <div className="habit-note-section">
          <button
            type="button"
            className={`habit-note-toggle ${noteOpen ? 'open' : ''}`}
            onClick={() => setNoteOpen((prev) => !prev)}
            aria-expanded={noteOpen}
          >
            <StickyNote size={14} aria-hidden="true" />
            <span>{noteOpen ? 'Скрыть заметку' : 'Заметка к выполнению'}</span>
          </button>

          {noteOpen && (
            <form className="habit-note-form" onSubmit={(e) => void handleSaveNote(e)}>
              <div className="habit-note-controls">
                {completedRecentDays.length > 1 ? (
                  <>
                    <label className="habit-note-date-label" htmlFor={`note-date-${habit.id}`}>
                      Дата:
                    </label>
                    <select
                      id={`note-date-${habit.id}`}
                      className="habit-note-date-select"
                      value={selectedNoteDate}
                      onChange={(e) => setSelectedNoteDate(e.target.value)}
                      disabled={noteLoading || noteSaving}
                    >
                      {completedRecentDays.map((day) => (
                        <option key={day.date} value={day.date}>
                          {day.isToday
                            ? `Сегодня (${formatRuDate(day.date)})`
                            : formatRuDate(day.date)}
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <>
                    <span className="habit-note-date-label">Дата:</span>
                    <span className="habit-note-date-static">
                      {selectedNoteDate === today
                        ? `Сегодня (${formatRuDate(selectedNoteDate)})`
                        : formatRuDate(selectedNoteDate)}
                    </span>
                  </>
                )}
              </div>

              <div className="habit-note-input-row">
                <input
                  type="text"
                  className="habit-note-input"
                  value={noteText}
                  onChange={(e) => {
                    setNoteText(e.target.value);
                    if (noteSaved) setNoteSaved(false);
                  }}
                  placeholder={
                    noteLoading ? 'Загружаем заметку...' : 'Как прошло выполнение? Добавьте заметку...'
                  }
                  aria-label={`Заметка для «${habit.title}» за ${formatRuDate(selectedNoteDate)}`}
                  disabled={noteLoading || noteSaving}
                />
                <button
                  type="submit"
                  className="btn btn-primary btn-xs"
                  disabled={noteLoading || noteSaving || !noteText.trim()}
                >
                  <Save size={13} />
                  <span>{noteSaving ? 'Сохраняем...' : 'Сохранить'}</span>
                </button>
              </div>

              {noteError && (
                <div className="habit-note-error" role="alert">
                  {noteError}
                </div>
              )}
              {noteSaved && !noteError && (
                <div className="habit-note-saved">Заметка сохранена и проиндексирована</div>
              )}
            </form>
          )}
        </div>
      )}
    </article>
  );
}
