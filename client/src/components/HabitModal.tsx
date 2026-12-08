import { X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  COLOR_PRESETS,
  ICON_PRESETS,
  type Habit,
  type HabitCategory,
  type HabitInput,
} from '../types';
import { HabitIcon } from './HabitIcon';

interface HabitModalProps {
  open: boolean;
  editingHabit: Habit | null;
  onClose: () => void;
  onSubmit: (input: HabitInput) => Promise<void>;
}

const DEFAULT_FORM: HabitInput = {
  title: '',
  description: '',
  category: 'health',
  color: '#10b981',
  icon: 'sparkles',
  targetDaysPerWeek: 7,
};

export function HabitModal({ open, editingHabit, onClose, onSubmit }: HabitModalProps) {
  const [title, setTitle] = useState(DEFAULT_FORM.title);
  const [description, setDescription] = useState(DEFAULT_FORM.description);
  const [category, setCategory] = useState<HabitCategory>(DEFAULT_FORM.category);
  const [color, setColor] = useState(DEFAULT_FORM.color);
  const [icon, setIcon] = useState(DEFAULT_FORM.icon);
  const [targetDaysPerWeek, setTargetDaysPerWeek] = useState(DEFAULT_FORM.targetDaysPerWeek);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;

    if (editingHabit) {
      setTitle(editingHabit.title);
      setDescription(editingHabit.description);
      setCategory(editingHabit.category);
      setColor(editingHabit.color);
      setIcon(editingHabit.icon);
      setTargetDaysPerWeek(editingHabit.targetDaysPerWeek);
    } else {
      setTitle(DEFAULT_FORM.title);
      setDescription(DEFAULT_FORM.description);
      setCategory(DEFAULT_FORM.category);
      setColor(DEFAULT_FORM.color);
      setIcon(DEFAULT_FORM.icon);
      setTargetDaysPerWeek(DEFAULT_FORM.targetDaysPerWeek);
    }
    setError(null);
  }, [open, editingHabit]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Введите название привычки');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        title: trimmedTitle,
        description: description.trim(),
        category,
        color,
        icon,
        targetDaysPerWeek,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить привычку');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="habit-modal-title"
      >
        <div className="modal-header">
          <h2 id="habit-modal-title">
            {editingHabit ? 'Редактировать привычку' : 'Новая привычка'}
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Закрыть окно"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-form" noValidate>
          <div className="form-field">
            <label htmlFor="habit-title">Название *</label>
            <input
              id="habit-title"
              type="text"
              maxLength={80}
              placeholder="Например: Чтение 30 минут"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={submitting}
              autoFocus
            />
          </div>

          <div className="form-field">
            <label htmlFor="habit-description">Описание (необязательно)</label>
            <textarea
              id="habit-description"
              rows={2}
              maxLength={300}
              placeholder="Короткая заметка о цели или времени выполнения"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="form-row-two">
            <div className="form-field">
              <label htmlFor="habit-category">Категория</label>
              <select
                id="habit-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as HabitCategory)}
                disabled={submitting}
              >
                {CATEGORY_ORDER.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <span className="field-label" id="habit-target-days-label">
                Цель: дней в неделю ({targetDaysPerWeek})
              </span>
              <div
                className="target-days-picker"
                role="group"
                aria-labelledby="habit-target-days-label"
              >
                {[1, 2, 3, 4, 5, 6, 7].map((num) => (
                  <button
                    key={num}
                    type="button"
                    className={`target-day-btn ${targetDaysPerWeek === num ? 'active' : ''}`}
                    onClick={() => setTargetDaysPerWeek(num)}
                    aria-pressed={targetDaysPerWeek === num}
                    disabled={submitting}
                  >
                    {num}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="form-field">
            <span className="field-label">Цвет акцента</span>
            <div className="color-picker">
              {COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.hex}
                  type="button"
                  className={`color-swatch ${color === preset.hex ? 'selected' : ''}`}
                  style={{ backgroundColor: preset.hex }}
                  onClick={() => setColor(preset.hex)}
                  aria-label={`Цвет: ${preset.name}`}
                  aria-pressed={color === preset.hex}
                />
              ))}
            </div>
          </div>

          <div className="form-field">
            <span className="field-label">Иконка</span>
            <div className="icon-picker">
              {ICON_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`icon-option ${icon === preset.id ? 'selected' : ''}`}
                  style={
                    icon === preset.id
                      ? { borderColor: color, color, backgroundColor: `${color}18` }
                      : undefined
                  }
                  onClick={() => setIcon(preset.id)}
                  aria-label={`Иконка: ${preset.label}`}
                  aria-pressed={icon === preset.id}
                  title={preset.label}
                >
                  <HabitIcon name={preset.id} size={18} />
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Отмена
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? 'Сохранение...'
                : editingHabit
                  ? 'Сохранить изменения'
                  : 'Создать привычку'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
