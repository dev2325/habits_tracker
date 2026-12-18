import { Search, Sparkles, X } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { type HabitNoteSearchMatch, searchHabitNotes } from '../api/habitNotes';
import type { Habit } from '../types';
import { formatRuDate } from '../utils/dates';

interface SmartNotesSearchProps {
  habits: Habit[];
}

export function SmartNotesSearch({ habits }: SmartNotesSearchProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<HabitNoteSearchMatch[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const habitsById = useMemo(() => new Map(habits.map((h) => [h.id, h])), [habits]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    setLoading(true);
    setError(null);
    try {
      const matches = await searchHabitNotes(trimmed);
      setResults(matches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить поиск');
      setResults(null);
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setQuery('');
    setResults(null);
    setError(null);
  };

  return (
    <section className="smart-search-card" aria-label="Умный поиск по заметкам">
      <div className="smart-search-header">
        <div className="smart-search-title-row">
          <Sparkles size={16} className="smart-search-icon" aria-hidden="true" />
          <h3 className="smart-search-title">Умный поиск по заметкам</h3>
        </div>
        <span className="smart-search-subtitle">Семантический поиск по вашим записям</span>
      </div>

      <form className="smart-search-form" onSubmit={(e) => void handleSubmit(e)}>
        <div className="smart-search-input-wrap">
          <Search size={16} className="smart-search-input-icon" aria-hidden="true" />
          <input
            type="search"
            className="smart-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Например: самочувствие после пробежки или идеи из книги..."
            aria-label="Поисковый запрос по заметкам"
            disabled={loading}
          />
          {(query || results !== null) && (
            <button
              type="button"
              className="smart-search-clear"
              onClick={handleClear}
              aria-label="Очистить поиск"
              title="Очистить"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={loading || !query.trim()}
        >
          {loading ? 'Ищем...' : 'Найти'}
        </button>
      </form>

      {error && (
        <div className="smart-search-error" role="alert">
          {error}
        </div>
      )}

      {results !== null && !error && (
        <div className="smart-search-results">
          {results.length === 0 ? (
            <p className="smart-search-empty">Похожих заметок пока не найдено.</p>
          ) : (
            <ul className="smart-search-list">
              {results.map((item) => {
                const habit = item.habit_id ? habitsById.get(item.habit_id) : undefined;
                const habitTitle = habit?.title ?? item.habit_title;
                const similarityPct =
                  typeof item.similarity === 'number'
                    ? Math.round(item.similarity * 100)
                    : null;

                return (
                  <li key={item.id} className="smart-search-item">
                    <div className="smart-search-item-meta">
                      {habitTitle && (
                        <span className="smart-search-habit-badge">
                          {habit && (
                            <span
                              className="smart-search-habit-dot"
                              style={{ backgroundColor: habit.color }}
                              aria-hidden="true"
                            />
                          )}
                          {habitTitle}
                        </span>
                      )}
                      {item.completed_date && (
                        <span className="smart-search-date">
                          {formatRuDate(item.completed_date)}
                        </span>
                      )}
                      {similarityPct !== null && (
                        <span className="smart-search-score" title="Семантическое совпадение">
                          {similarityPct}%
                        </span>
                      )}
                    </div>
                    <p className="smart-search-note">{item.note}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
