const SHORT_WEEKDAYS_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'] as const;
const SHORT_MONTHS_RU = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
] as const;

export function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalToday(now: Date = new Date()): string {
  return formatLocalDate(now);
}

export function parseISODate(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function addLocalDays(dateStr: string, delta: number): string {
  const date = parseISODate(dateStr);
  date.setDate(date.getDate() + delta);
  return formatLocalDate(date);
}

export interface RecentDayItem {
  date: string;
  weekday: string;
  dayNumber: number;
  isToday: boolean;
}

export function getLast7Days(today: string = getLocalToday()): RecentDayItem[] {
  const items: RecentDayItem[] = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const dateStr = addLocalDays(today, offset);
    const parsed = parseISODate(dateStr);
    items.push({
      date: dateStr,
      weekday: SHORT_WEEKDAYS_RU[parsed.getDay()],
      dayNumber: parsed.getDate(),
      isToday: offset === 0,
    });
  }
  return items;
}

export function formatRuDate(dateStr: string): string {
  const d = parseISODate(dateStr);
  return `${d.getDate()} ${SHORT_MONTHS_RU[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatTodayHeading(today: string = getLocalToday()): string {
  const d = parseISODate(today);
  return new Intl.DateTimeFormat('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(d);
}

export function getShortMonthRu(dateStr: string): string {
  const d = parseISODate(dateStr);
  return SHORT_MONTHS_RU[d.getMonth()];
}
