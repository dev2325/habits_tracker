import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { calculateCurrentStreak } from '../services/streakService.js';
import type { AchievementRow, HabitRow, PublicUser } from '../types/index.js';
import type {
  HabitPatch,
  HabitStatusFilter,
  LogEntry,
  NewHabitInput,
  Repository,
  RepositoryContext,
  RepositoryFactory,
} from './repository.js';

const HABIT_COLUMNS = `id, user_id, title, description, category, color, icon,
  target_days_per_week, archived_at, created_at, updated_at`;

/**
 * Адаптер поверх `node:sqlite` (`:memory:`) — только для быстрых автономных тестов
 * доменной логики без сети. В рантайме API используется SupabaseRepository.
 */
export class SqliteRepository implements Repository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly userId: string,
  ) {}

  async getProfile(): Promise<PublicUser | null> {
    const row = this.db
      .prepare('SELECT id, email, name, avatar_url, created_at FROM users WHERE id = ?')
      .get(this.userId) as
      | { id: string; email: string; name: string; avatar_url: string | null; created_at: string }
      | undefined;
    return row
      ? {
          id: row.id,
          email: row.email,
          name: row.name,
          avatarUrl: row.avatar_url ?? null,
          createdAt: row.created_at,
        }
      : null;
  }

  async updateAvatarUrl(avatarUrl: string | null): Promise<PublicUser | null> {
    this.db
      .prepare('UPDATE users SET avatar_url = ? WHERE id = ?')
      .run(avatarUrl, this.userId);
    return this.getProfile();
  }

  async listHabits(status: HabitStatusFilter): Promise<HabitRow[]> {
    const filter =
      status === 'active'
        ? 'AND archived_at IS NULL'
        : status === 'archived'
          ? 'AND archived_at IS NOT NULL'
          : '';
    return this.db
      .prepare(
        `SELECT ${HABIT_COLUMNS} FROM habits
         WHERE user_id = ? ${filter}
         ORDER BY created_at DESC`,
      )
      .all(this.userId) as unknown as HabitRow[];
  }

  async getHabit(habitId: string): Promise<HabitRow | null> {
    const row = this.db
      .prepare(`SELECT ${HABIT_COLUMNS} FROM habits WHERE id = ? AND user_id = ?`)
      .get(habitId, this.userId) as unknown as HabitRow | undefined;
    return row ?? null;
  }

  async createHabit(input: NewHabitInput): Promise<HabitRow> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO habits (
           id, user_id, title, description, category, color, icon,
           target_days_per_week, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        this.userId,
        input.title,
        input.description,
        input.category,
        input.color,
        input.icon,
        input.targetDaysPerWeek,
        now,
        now,
      );
    return (await this.getHabit(id))!;
  }

  async updateHabit(habitId: string, patch: HabitPatch): Promise<HabitRow | null> {
    this.db
      .prepare(
        `UPDATE habits
         SET title = ?, description = ?, category = ?, color = ?, icon = ?,
             target_days_per_week = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.title,
        patch.description,
        patch.category,
        patch.color,
        patch.icon,
        patch.target_days_per_week,
        patch.updated_at,
        habitId,
        this.userId,
      );
    return this.getHabit(habitId);
  }

  async setHabitArchived(habitId: string, archivedAt: string | null): Promise<HabitRow | null> {
    this.db
      .prepare('UPDATE habits SET archived_at = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(archivedAt, new Date().toISOString(), habitId, this.userId);
    return this.getHabit(habitId);
  }

  async deleteHabit(habitId: string): Promise<boolean> {
    const result = this.db
      .prepare('DELETE FROM habits WHERE id = ? AND user_id = ?')
      .run(habitId, this.userId);
    return Number(result.changes) > 0;
  }

  async listLogs(): Promise<LogEntry[]> {
    return this.db
      .prepare(
        `SELECT habit_id, completed_date, created_at
         FROM habit_logs WHERE user_id = ?
         ORDER BY completed_date ASC`,
      )
      .all(this.userId) as unknown as LogEntry[];
  }

  async listHabitDates(habitId: string): Promise<string[]> {
    const rows = this.db
      .prepare(
        `SELECT completed_date FROM habit_logs
         WHERE habit_id = ? AND user_id = ?
         ORDER BY completed_date ASC`,
      )
      .all(habitId, this.userId) as Array<{ completed_date: string }>;
    return rows.map((r) => r.completed_date);
  }

  async getHabitStreak(habitId: string, today: string): Promise<number> {
    const dates = await this.listHabitDates(habitId);
    return calculateCurrentStreak(dates, today);
  }

  async hasLog(habitId: string, date: string): Promise<boolean> {
    const row = this.db
      .prepare(
        'SELECT id FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = ?',
      )
      .get(habitId, this.userId, date);
    return Boolean(row);
  }

  async addLog(habitId: string, date: string): Promise<void> {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO habit_logs (id, habit_id, user_id, completed_date, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(crypto.randomUUID(), habitId, this.userId, date, new Date().toISOString());
  }

  async removeLog(habitId: string, date: string): Promise<void> {
    this.db
      .prepare('DELETE FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = ?')
      .run(habitId, this.userId, date);
  }

  async listAchievements(): Promise<AchievementRow[]> {
    return this.db
      .prepare(
        `SELECT id, user_id, achievement_code, unlocked_at
         FROM achievements WHERE user_id = ?`,
      )
      .all(this.userId) as unknown as AchievementRow[];
  }

  async unlockAchievement(code: string): Promise<AchievementRow | null> {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO achievements (id, user_id, achievement_code, unlocked_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(crypto.randomUUID(), this.userId, code, new Date().toISOString());
    const row = this.db
      .prepare(
        `SELECT id, user_id, achievement_code, unlocked_at
         FROM achievements WHERE user_id = ? AND achievement_code = ?`,
      )
      .get(this.userId, code) as unknown as AchievementRow | undefined;
    return row ?? null;
  }
}

export function createSqliteRepositoryFactory(db: DatabaseSync): RepositoryFactory {
  return {
    forUser({ userId }: RepositoryContext): Repository {
      return new SqliteRepository(db, userId);
    },
  };
}
