export type HabitCategory =
  | 'health'
  | 'sport'
  | 'learning'
  | 'work'
  | 'mindfulness'
  | 'other';

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  createdAt: string;
}

export interface WeeklyProgress {
  completed: number;
  target: number;
  percentage: number;
}

export interface Habit {
  id: string;
  userId: string;
  title: string;
  description: string;
  category: HabitCategory;
  color: string;
  icon: string;
  targetDaysPerWeek: number;
  isArchived?: boolean;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  currentStreak: number;
  bestStreak: number;
  completedToday: boolean;
  weeklyProgress: WeeklyProgress;
  completedDates: string[];
  totalCompletions: number;
}

export interface HabitInput {
  title: string;
  description: string;
  category: HabitCategory;
  color: string;
  icon: string;
  targetDaysPerWeek: number;
}

export interface HeatmapDay {
  date: string;
  count: number;
  totalHabits: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface AchievementItem {
  code: string;
  title: string;
  description: string;
  icon: string;
  unlocked: boolean;
  unlockedAt: string | null;
  progress: number;
  target: number;
  percentage: number;
}

export interface AchievementsResponse {
  achievements: AchievementItem[];
  summary: {
    unlockedCount: number;
    totalCount: number;
    completionPercentage: number;
  };
  monthlyHeatmap: HeatmapDay[];
}

export interface WeekdayStat {
  dayIndex: number;
  label: string;
  count: number;
  rate: number;
}

export interface CategoryStat {
  category: HabitCategory;
  habitCount: number;
  completionsLast30Days: number;
  rate: number;
}

export interface HabitRanking {
  id: string;
  title: string;
  category: HabitCategory;
  color: string;
  icon: string;
  currentStreak: number;
  bestStreak: number;
  completionRate30Days: number;
  totalCompletions: number;
}

export interface StatsOverview {
  kpi: {
    totalHabits: number;
    completedToday: number;
    todayRate: number;
    weeklyRate: number;
    bestStreak: number;
    totalCompletions: number;
  };
  heatmap: HeatmapDay[];
  weekdayBreakdown: WeekdayStat[];
  categoryBreakdown: CategoryStat[];
  habitRankings: HabitRanking[];
}

export const CATEGORY_LABELS: Record<HabitCategory, string> = {
  health: 'Здоровье',
  sport: 'Спорт',
  learning: 'Обучение',
  work: 'Работа',
  mindfulness: 'Осознанность',
  other: 'Другое',
};

export const CATEGORY_ORDER: HabitCategory[] = [
  'health',
  'sport',
  'learning',
  'work',
  'mindfulness',
  'other',
];

export const COLOR_PRESETS = [
  { hex: '#10b981', name: 'Изумрудный' },
  { hex: '#3b82f6', name: 'Синий' },
  { hex: '#8b5cf6', name: 'Фиолетовый' },
  { hex: '#f97316', name: 'Оранжевый' },
  { hex: '#ec4899', name: 'Розовый' },
  { hex: '#14b8a6', name: 'Бирюзовый' },
  { hex: '#eab308', name: 'Янтарный' },
  { hex: '#ef4444', name: 'Красный' },
] as const;

export const ICON_PRESETS = [
  { id: 'sparkles', label: 'Звёзды' },
  { id: 'flame', label: 'Огонь' },
  { id: 'heart', label: 'Здоровье' },
  { id: 'dumbbell', label: 'Спорт' },
  { id: 'book', label: 'Чтение' },
  { id: 'brain', label: 'Ум' },
  { id: 'droplets', label: 'Вода' },
  { id: 'sun', label: 'Утро' },
  { id: 'code', label: 'Код' },
  { id: 'target', label: 'Цель' },
  { id: 'leaf', label: 'Баланс' },
  { id: 'music', label: 'Творчество' },
] as const;
