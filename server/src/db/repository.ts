import type {
  AchievementRow,
  HabitCategory,
  HabitRow,
  PublicUser,
} from '../types/index.js';

export type HabitStatusFilter = 'active' | 'archived' | 'all';

export interface NewHabitInput {
  title: string;
  description: string;
  category: HabitCategory;
  color: string;
  icon: string;
  targetDaysPerWeek: number;
}

export interface HabitPatch {
  title: string;
  description: string;
  category: HabitCategory;
  color: string;
  icon: string;
  target_days_per_week: number;
  updated_at: string;
}

export interface LogEntry {
  habit_id: string;
  completed_date: string;
  created_at: string;
}

/**
 * Асинхронный слой доступа к данным, привязанный к одному пользователю.
 * Все методы работают только с данными владельца (user_id).
 */
export interface Repository {
  getProfile(): Promise<PublicUser | null>;
  updateAvatarUrl(avatarUrl: string | null): Promise<PublicUser | null>;

  listHabits(status: HabitStatusFilter): Promise<HabitRow[]>;
  getHabit(habitId: string): Promise<HabitRow | null>;
  createHabit(input: NewHabitInput): Promise<HabitRow>;
  updateHabit(habitId: string, patch: HabitPatch): Promise<HabitRow | null>;
  setHabitArchived(habitId: string, archivedAt: string | null): Promise<HabitRow | null>;
  deleteHabit(habitId: string): Promise<boolean>;

  /** Все отметки пользователя, отсортированные по completed_date ASC. */
  listLogs(): Promise<LogEntry[]>;
  listHabitDates(habitId: string): Promise<string[]>;
  /** Текущая серия привычки (в Supabase — через RPC `get_habit_streak`). */
  getHabitStreak(habitId: string, today: string): Promise<number>;
  hasLog(habitId: string, date: string): Promise<boolean>;
  addLog(habitId: string, date: string): Promise<void>;
  removeLog(habitId: string, date: string): Promise<void>;

  listAchievements(): Promise<AchievementRow[]>;
  /** Идемпотентно фиксирует достижение и возвращает сохранённую строку. */
  unlockAchievement(code: string): Promise<AchievementRow | null>;
}

export interface RepositoryContext {
  userId: string;
  accessToken: string;
}

export interface RepositoryFactory {
  forUser(ctx: RepositoryContext): Repository;
}
