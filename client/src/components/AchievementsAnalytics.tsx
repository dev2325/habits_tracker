import {
  Award,
  CheckCircle2,
  Download,
  Flame,
  Layers,
  Lock,
  Sparkles,
  Star,
  Trophy,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { apiClient } from '../api/client';
import type { AchievementsResponse } from '../types';
import { formatRuDate, getLocalToday } from '../utils/dates';
import { ActivityHeatmap } from './ActivityHeatmap';

type AchievementFilter = 'all' | 'unlocked' | 'locked';

interface AchievementsAnalyticsProps {
  data: AchievementsResponse;
  today?: string;
  onExportCsv?: (today: string) => Promise<{ csvText: string; filename: string }>;
}

function AchievementIcon({ name, size = 20 }: { name: string; size?: number }) {
  switch (name) {
    case 'check-circle':
      return <CheckCircle2 size={size} />;
    case 'layers':
      return <Layers size={size} />;
    case 'flame':
      return <Flame size={size} />;
    case 'trophy':
      return <Trophy size={size} />;
    case 'award':
      return <Award size={size} />;
    case 'star':
      return <Star size={size} />;
    case 'sparkles':
    default:
      return <Sparkles size={size} />;
  }
}

function formatUnlockedDateRu(unlockedAt: string): string {
  const isoDateMatch = unlockedAt.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoDateMatch) {
    return formatRuDate(isoDateMatch[1]);
  }
  const parsed = new Date(unlockedAt);
  if (!Number.isNaN(parsed.getTime())) {
    return new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(parsed);
  }
  return unlockedAt;
}

function triggerBrowserCsvDownload(csvText: string, filename: string): void {
  const contentWithBom = csvText.startsWith('\uFEFF') ? csvText : `\uFEFF${csvText}`;
  const blob = new Blob([contentWithBom], { type: 'text/csv;charset=utf-8;' });

  const canCreateObjectUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
  const href = canCreateObjectUrl
    ? URL.createObjectURL(blob)
    : `data:text/csv;charset=utf-8,${encodeURIComponent(contentWithBom)}`;

  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);

  const isJsdom =
    typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent ?? '');
  if (isJsdom) {
    anchor.addEventListener('click', (event) => event.preventDefault(), { once: true });
  }
  anchor.click();

  document.body.removeChild(anchor);

  if (canCreateObjectUrl && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(href);
  }
}

export function AchievementsAnalytics({
  data,
  today = getLocalToday(),
  onExportCsv,
}: AchievementsAnalyticsProps) {
  const [filter, setFilter] = useState<AchievementFilter>('all');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const { achievements, summary, monthlyHeatmap } = data;

  const filteredAchievements = useMemo(() => {
    if (filter === 'unlocked') {
      return achievements.filter((item) => item.unlocked);
    }
    if (filter === 'locked') {
      return achievements.filter((item) => !item.unlocked);
    }
    return achievements;
  }, [achievements, filter]);

  const handleExport = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const exporter = onExportCsv ?? ((t: string) => apiClient.exportHabitsCsv(t));
      const { csvText, filename } = await exporter(today);
      triggerBrowserCsvDownload(csvText, filename);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Не удалось скачать CSV-отчёт',
      );
    } finally {
      setExporting(false);
    }
  };

  const overallPercent = Math.min(100, Math.max(0, summary.completionPercentage));

  return (
    <div className="achievements-view">
      <section
        className="panel achievements-hero"
        aria-label="Сводка достижений и экспорт данных"
      >
        <div className="achievements-hero-top">
          <div className="achievements-hero-info">
            <div className="achievements-hero-badge" aria-hidden="true">
              <Trophy size={24} />
            </div>
            <div>
              <span className="achievements-eyebrow">Система геймификации</span>
              <h2 className="achievements-hero-title">
                Открыто {summary.unlockedCount} из {summary.totalCount} достижений
              </h2>
              <p className="achievements-hero-subtitle">
                Выполняйте привычки регулярно, собирайте награды и выгружайте историю в CSV.
              </p>
            </div>
          </div>

          <div className="achievements-hero-actions">
            <button
              type="button"
              className="btn btn-secondary achievements-export-btn"
              onClick={() => void handleExport()}
              disabled={exporting}
            >
              <Download size={16} aria-hidden="true" />
              <span>{exporting ? 'Подготовка CSV...' : 'Скачать CSV-отчёт'}</span>
            </button>
          </div>
        </div>

        <div className="achievements-overall-progress">
          <div className="achievements-overall-row">
            <span>Общий прогресс коллекции наград</span>
            <strong>
              {summary.unlockedCount} / {summary.totalCount} ({overallPercent}%)
            </strong>
          </div>
          <div
            className="progress-track progress-track-lg"
            role="progressbar"
            aria-label="Общий прогресс достижений"
            aria-valuenow={overallPercent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="progress-fill progress-fill-gold"
              style={{ width: `${overallPercent}%` }}
            />
          </div>
        </div>

        {exportError && (
          <div className="error-banner achievements-export-error" role="alert">
            {exportError}
          </div>
        )}
      </section>

      <ActivityHeatmap
        days={monthlyHeatmap}
        title="Тепловая карта активности за месяц"
        subtitle="Активность за последние 30 дней"
        ariaLabel="Тепловая карта активности за последние 30 дней"
        cellTestId="monthly-heatmap-cell"
      />

      <section className="panel achievements-catalog" aria-label="Список достижений">
        <div className="panel-header achievements-catalog-header">
          <div>
            <h3>Коллекция наград</h3>
            <p className="panel-subtitle">
              Отслеживайте прогресс по каждой цели и открывайте новые бейджи
            </p>
          </div>

          <div
            className="achievements-filters"
            role="group"
            aria-label="Фильтр достижений"
          >
            <button
              type="button"
              className={`filter-pill ${filter === 'all' ? 'active' : ''}`}
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
            >
              Все
            </button>
            <button
              type="button"
              className={`filter-pill ${filter === 'unlocked' ? 'active' : ''}`}
              aria-pressed={filter === 'unlocked'}
              onClick={() => setFilter('unlocked')}
            >
              Полученные
            </button>
            <button
              type="button"
              className={`filter-pill ${filter === 'locked' ? 'active' : ''}`}
              aria-pressed={filter === 'locked'}
              onClick={() => setFilter('locked')}
            >
              Заблокированные
            </button>
          </div>
        </div>

        {filteredAchievements.length === 0 ? (
          <div className="achievements-empty">
            <p>
              {filter === 'unlocked'
                ? 'У вас пока нет полученных достижений — отметьте выполнение привычки, чтобы открыть первые награды!'
                : filter === 'locked'
                  ? 'Поздравляем! Все доступные достижения уже разблокированы.'
                  : 'Список достижений пока пуст.'}
            </p>
          </div>
        ) : (
          <div className="achievements-grid">
            {filteredAchievements.map((item) => {
              const displayPct = item.unlocked
                ? 100
                : Math.min(100, Math.max(0, item.percentage));

              return (
                <article
                  key={item.code}
                  data-testid={`achievement-card-${item.code}`}
                  className={`achievement-card ${item.unlocked ? 'is-unlocked' : 'is-locked'}`}
                >
                  <div className="achievement-card-top">
                    <div
                      className={`achievement-icon-box ${item.unlocked ? 'unlocked' : 'locked'}`}
                      aria-hidden="true"
                    >
                      <AchievementIcon name={item.icon} size={20} />
                    </div>

                    {item.unlocked ? (
                      <span className="achievement-badge achievement-badge-unlocked">
                        <CheckCircle2 size={13} aria-hidden="true" />
                        Получено
                      </span>
                    ) : (
                      <span className="achievement-badge achievement-badge-locked">
                        <Lock size={12} aria-hidden="true" />
                        Заблокировано
                      </span>
                    )}
                  </div>

                  <div className="achievement-card-body">
                    <h4 className="achievement-title">{item.title}</h4>
                    <p className="achievement-description">{item.description}</p>
                  </div>

                  <div className="achievement-card-footer">
                    <div className="achievement-progress-meta">
                      <span className="achievement-date-label">
                        {item.unlocked && item.unlockedAt
                          ? `Открыто: ${formatUnlockedDateRu(item.unlockedAt)}`
                          : item.unlocked
                            ? 'Награда получена'
                            : 'Прогресс'}
                      </span>
                      <strong className="achievement-progress-text">
                        {item.progress} / {item.target} ({displayPct}%)
                      </strong>
                    </div>

                    <div
                      className="progress-track"
                      role="progressbar"
                      aria-label={`Прогресс достижения «${item.title}»`}
                      aria-valuenow={displayPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className={`progress-fill ${item.unlocked ? 'progress-fill-gold' : 'progress-fill-muted'}`}
                        style={{ width: `${displayPct}%` }}
                      />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
