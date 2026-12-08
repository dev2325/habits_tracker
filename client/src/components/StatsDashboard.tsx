import { Award, CalendarCheck2, CheckCircle2, Flame, TrendingUp } from 'lucide-react';
import { CATEGORY_LABELS, type StatsOverview } from '../types';
import { ActivityHeatmap } from './ActivityHeatmap';
import { HabitIcon } from './HabitIcon';

interface StatsDashboardProps {
  stats: StatsOverview;
}

export function StatsDashboard({ stats }: StatsDashboardProps) {
  const { kpi, heatmap, weekdayBreakdown, categoryBreakdown, habitRankings } = stats;
  const maxWeekdayRate = Math.max(100, ...weekdayBreakdown.map((d) => d.rate));

  return (
    <div className="stats-dashboard">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon kpi-icon-emerald">
            <CheckCircle2 size={20} />
          </div>
          <div className="kpi-content">
            <span className="kpi-label">Сегодня</span>
            <strong className="kpi-value">
              {kpi.completedToday} / {kpi.totalHabits}
            </strong>
            <span className="kpi-meta">{kpi.todayRate}% выполнено</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon kpi-icon-blue">
            <TrendingUp size={20} />
          </div>
          <div className="kpi-content">
            <span className="kpi-label">За неделю</span>
            <strong className="kpi-value">{kpi.weeklyRate}%</strong>
            <span className="kpi-meta">средний прогресс цели</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon kpi-icon-orange">
            <Flame size={20} />
          </div>
          <div className="kpi-content">
            <span className="kpi-label">Лучший стрик</span>
            <strong className="kpi-value">{kpi.bestStreak} дн.</strong>
            <span className="kpi-meta">рекордная серия</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon kpi-icon-purple">
            <CalendarCheck2 size={20} />
          </div>
          <div className="kpi-content">
            <span className="kpi-label">Всего отметок</span>
            <strong className="kpi-value">{kpi.totalCompletions}</strong>
            <span className="kpi-meta">за всё время</span>
          </div>
        </div>
      </div>

      <ActivityHeatmap days={heatmap} />

      <div className="analytics-two-col">
        <section className="panel" aria-label="Активность по дням недели">
          <div className="panel-header">
            <div>
              <h3>Активность по дням недели</h3>
              <p className="panel-subtitle">Процент выполнения за последние 12 недель</p>
            </div>
          </div>

          <div className="weekday-chart-wrap">
            <svg
              viewBox="0 0 350 165"
              className="weekday-svg"
              role="img"
              aria-label="График выполнения привычек по дням недели"
            >
              {[0, 50, 100].map((tick) => {
                const y = 130 - (tick / maxWeekdayRate) * 100;
                return (
                  <g key={tick}>
                    <line x1="28" y1={y} x2="340" y2={y} className="chart-grid-line" />
                    <text x="22" y={y + 4} textAnchor="end" className="chart-axis-text">
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {weekdayBreakdown.map((item, idx) => {
                const barWidth = 28;
                const gap = 16;
                const x = 38 + idx * (barWidth + gap);
                const height = Math.max(4, (item.rate / maxWeekdayRate) * 100);
                const y = 130 - height;

                return (
                  <g key={item.label}>
                    <rect
                      x={x}
                      y={y}
                      width={barWidth}
                      height={height}
                      rx={6}
                      className="chart-bar"
                    >
                      <title>
                        {item.label}: {item.rate}% ({item.count} отм.)
                      </title>
                    </rect>
                    <text x={x + barWidth / 2} y={y - 6} textAnchor="middle" className="chart-val-text">
                      {item.rate}%
                    </text>
                    <text x={x + barWidth / 2} y="150" textAnchor="middle" className="chart-label-text">
                      {item.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        <section className="panel" aria-label="Прогресс по категориям">
          <div className="panel-header">
            <div>
              <h3>По категориям</h3>
              <p className="panel-subtitle">Стабильность за последние 30 дней</p>
            </div>
          </div>

          {categoryBreakdown.length === 0 ? (
            <p className="empty-inline">Добавьте привычки, чтобы увидеть разбивку по категориям.</p>
          ) : (
            <ul className="category-stats-list">
              {categoryBreakdown.map((item) => (
                <li key={item.category} className="category-stat-item">
                  <div className="category-stat-row">
                    <span>
                      <strong>{CATEGORY_LABELS[item.category]}</strong>
                      <small>
                        {' '}
                        · {item.habitCount} прив. · {item.completionsLast30Days} отм.
                      </small>
                    </span>
                    <strong>{item.rate}%</strong>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${item.rate}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel" aria-label="Рейтинг стабильности привычек">
        <div className="panel-header">
          <div>
            <h3>Стабильность привычек (30 дней)</h3>
            <p className="panel-subtitle">Лидеры по регулярности и текущим сериям</p>
          </div>
          <Award size={20} className="muted-icon" />
        </div>

        {habitRankings.length === 0 ? (
          <p className="empty-inline">Пока нет данных о привычках.</p>
        ) : (
          <div className="rankings-list">
            {habitRankings.map((item) => (
              <div key={item.id} className="ranking-row">
                <div className="ranking-info">
                  <span
                    className="ranking-icon"
                    style={{ backgroundColor: `${item.color}1a`, color: item.color }}
                  >
                    <HabitIcon name={item.icon} size={16} />
                  </span>
                  <div>
                    <div className="ranking-title">{item.title}</div>
                    <div className="ranking-meta">
                      {CATEGORY_LABELS[item.category]} · Серия: {item.currentStreak} дн. · Рекорд:{' '}
                      {item.bestStreak} дн.
                    </div>
                  </div>
                </div>

                <div className="ranking-bar-col">
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${item.completionRate30Days}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                  <strong className="ranking-pct">{item.completionRate30Days}%</strong>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
