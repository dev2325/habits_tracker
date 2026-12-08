import { useMemo, useState } from 'react';
import type { HeatmapDay } from '../types';
import { formatRuDate, getShortMonthRu, parseISODate } from '../utils/dates';

interface ActivityHeatmapProps {
  days: HeatmapDay[];
  title?: string;
  subtitle?: string;
  ariaLabel?: string;
  cellTestId?: string;
}

const WEEKDAY_ROWS = ['Пн', '', 'Ср', '', 'Пт', '', 'Вс'] as const;

export function ActivityHeatmap({
  days,
  title = 'Карта активности',
  subtitle = 'Выполнение привычек за последние 12 недель',
  ariaLabel = 'Карта активности за 12 недель',
  cellTestId = 'heatmap-cell',
}: ActivityHeatmapProps) {
  const [hovered, setHovered] = useState<HeatmapDay | null>(null);

  // Align into Mon..Sun week columns
  const { weeks, monthLabels } = useMemo(() => {
    if (days.length === 0) {
      return { weeks: [] as Array<Array<HeatmapDay | null>>, monthLabels: [] as string[] };
    }

    const firstDate = parseISODate(days[0].date);
    const firstWeekdayMon0 = firstDate.getDay() === 0 ? 6 : firstDate.getDay() - 1;

    const padded: Array<HeatmapDay | null> = [
      ...Array.from({ length: firstWeekdayMon0 }, () => null),
      ...days,
    ];

    const cols: Array<Array<HeatmapDay | null>> = [];
    for (let i = 0; i < padded.length; i += 7) {
      const col = padded.slice(i, i + 7);
      while (col.length < 7) {
        col.push(null);
      }
      cols.push(col);
    }

    const labels: string[] = [];
    let lastMonth = '';
    for (const col of cols) {
      const firstReal = col.find((c): c is HeatmapDay => c !== null);
      if (!firstReal) {
        labels.push('');
        continue;
      }
      const month = getShortMonthRu(firstReal.date);
      if (month !== lastMonth) {
        labels.push(month);
        lastMonth = month;
      } else {
        labels.push('');
      }
    }

    return { weeks: cols, monthLabels: labels };
  }, [days]);

  return (
    <section className="panel" aria-label={ariaLabel}>
      <div className="panel-header">
        <div>
          <h3>{title}</h3>
          <p className="panel-subtitle">{subtitle}</p>
        </div>

        <div className="heatmap-legend" aria-label="Легенда интенсивности">
          <span>Меньше</span>
          {[0, 1, 2, 3, 4].map((lvl) => (
            <span key={lvl} className={`heatmap-cell level-${lvl}`} aria-hidden="true" />
          ))}
          <span>Больше</span>
        </div>
      </div>

      <div className="heatmap-scroll">
        <div className="heatmap-grid-wrapper">
          <div className="heatmap-months">
            <span className="heatmap-weekday-spacer" />
            {monthLabels.map((label, idx) => (
              <span key={idx} className="heatmap-month-label">
                {label}
              </span>
            ))}
          </div>

          <div className="heatmap-body">
            <div className="heatmap-weekdays" aria-hidden="true">
              {WEEKDAY_ROWS.map((label, idx) => (
                <span key={idx}>{label}</span>
              ))}
            </div>

            <div className="heatmap-columns">
              {weeks.map((week, colIdx) => (
                <div key={colIdx} className="heatmap-column">
                  {week.map((day, rowIdx) =>
                    day ? (
                      <button
                        key={day.date}
                        type="button"
                        data-testid={cellTestId}
                        data-date={day.date}
                        data-level={day.level}
                        className={`heatmap-cell level-${day.level}`}
                        onMouseEnter={() => setHovered(day)}
                        onMouseLeave={() => setHovered(null)}
                        onFocus={() => setHovered(day)}
                        onBlur={() => setHovered(null)}
                        aria-label={`${formatRuDate(day.date)}: выполнено ${day.count} из ${day.totalHabits}`}
                        title={`${formatRuDate(day.date)}: ${day.count} из ${day.totalHabits}`}
                      />
                    ) : (
                      <span key={`empty-${colIdx}-${rowIdx}`} className="heatmap-cell empty" />
                    ),
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="heatmap-footer" aria-live="polite">
        {hovered ? (
          <span>
            <strong>{formatRuDate(hovered.date)}</strong>: выполнено{' '}
            <strong>{hovered.count}</strong> из {hovered.totalHabits}
          </span>
        ) : (
          <span>Наведите на ячейку, чтобы увидеть статистику за конкретный день</span>
        )}
      </div>
    </section>
  );
}
