export const HABIT_CATEGORIES = [
  'health',
  'sport',
  'learning',
  'work',
  'mindfulness',
  'other',
] as const;

export type HabitCategory = (typeof HABIT_CATEGORIES)[number];

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  created_at: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface AuthUserPayload {
  id: string;
  email: string;
  name: string;
}

export interface HabitRow {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category: HabitCategory;
  color: string;
  icon: string;
  target_days_per_week: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HabitLogRow {
  id: string;
  habit_id: string;
  user_id: string;
  completed_date: string;
  created_at: string;
}

export interface WeeklyProgress {
  completed: number;
  target: number;
  percentage: number;
}

export interface HabitWithStats {
  id: string;
  userId: string;
  title: string;
  description: string;
  category: HabitCategory;
  color: string;
  icon: string;
  targetDaysPerWeek: number;
  isArchived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  currentStreak: number;
  bestStreak: number;
  completedToday: boolean;
  weeklyProgress: WeeklyProgress;
  completedDates: string[];
  totalCompletions: number;
}

export interface HeatmapDay {
  date: string;
  count: number;
  totalHabits: number;
  level: 0 | 1 | 2 | 3 | 4;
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

export interface AchievementRow {
  id: string;
  user_id: string;
  achievement_code: string;
  unlocked_at: string;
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

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, message: string, code = 'APP_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.name = 'AppError';
  }
}
