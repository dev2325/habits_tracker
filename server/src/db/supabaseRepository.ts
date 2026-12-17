import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AchievementRow, HabitRow, PublicUser } from '../types/index.js';
import { AppError } from '../types/index.js';
import type {
  HabitPatch,
  HabitStatusFilter,
  LogEntry,
  NewHabitInput,
  Repository,
  RepositoryContext,
  RepositoryFactory,
} from './repository.js';

const HABIT_COLUMNS =
  'id, user_id, title, description, category, color, icon, target_days_per_week, archived_at, created_at, updated_at';
const ACHIEVEMENT_COLUMNS = 'id, user_id, achievement_code, unlocked_at';
const PAGE_SIZE = 1000;
const UNIQUE_VIOLATION = '23505';

interface DbError {
  message: string;
  code?: string;
}

function fail(error: DbError, action: string): never {
  console.error(`[supabase] ${action}: ${error.code ?? ''} ${error.message}`);
  throw new AppError(500, 'Ошибка при обращении к базе данных', 'DATABASE_ERROR');
}

function iso(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}

function toHabitRow(row: HabitRow): HabitRow {
  return {
    ...row,
    archived_at: row.archived_at ? iso(row.archived_at) : null,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

/**
 * Репозиторий поверх request-scoped Supabase-клиента: Publishable Key + Bearer-токен
 * пользователя, поэтому все запросы идут от роли `authenticated` под контролем RLS.
 * Фильтр по user_id добавляется дополнительно (defense in depth).
 */
export class SupabaseRepository implements Repository {
  constructor(
    private readonly client: SupabaseClient,
    private readonly userId: string,
  ) {}

  async getProfile(): Promise<PublicUser | null> {
    const { data, error } = await this.client
      .from('profiles')
      .select('id, email, name, avatar_url, created_at')
      .eq('id', this.userId)
      .maybeSingle();
    if (error) fail(error, 'getProfile');
    if (!data) return null;
    return {
      id: data.id as string,
      email: data.email as string,
      name: data.name as string,
      avatarUrl: (data.avatar_url as string | null) ?? null,
      createdAt: iso(data.created_at as string),
    };
  }

  async updateAvatarUrl(avatarUrl: string | null): Promise<PublicUser | null> {
    const { data, error } = await this.client
      .from('profiles')
      .update({ avatar_url: avatarUrl })
      .eq('id', this.userId)
      .select('id, email, name, avatar_url, created_at')
      .maybeSingle();
    if (error) fail(error, 'updateAvatarUrl');
    if (!data) return null;
    return {
      id: data.id as string,
      email: data.email as string,
      name: data.name as string,
      avatarUrl: (data.avatar_url as string | null) ?? null,
      createdAt: iso(data.created_at as string),
    };
  }

  async listHabits(status: HabitStatusFilter): Promise<HabitRow[]> {
    let query = this.client.from('habits').select(HABIT_COLUMNS).eq('user_id', this.userId);
    if (status === 'active') query = query.is('archived_at', null);
    if (status === 'archived') query = query.not('archived_at', 'is', null);
    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) fail(error, 'listHabits');
    return ((data ?? []) as unknown as HabitRow[]).map(toHabitRow);
  }

  async getHabit(habitId: string): Promise<HabitRow | null> {
    const { data, error } = await this.client
      .from('habits')
      .select(HABIT_COLUMNS)
      .eq('id', habitId)
      .eq('user_id', this.userId)
      .maybeSingle();
    if (error) {
      // Невалидный UUID в пути — это просто «не найдено» для клиента API.
      if (error.code === '22P02') return null;
      fail(error, 'getHabit');
    }
    return data ? toHabitRow(data as unknown as HabitRow) : null;
  }

  async createHabit(input: NewHabitInput): Promise<HabitRow> {
    const { data, error } = await this.client
      .from('habits')
      .insert({
        user_id: this.userId,
        title: input.title,
        description: input.description,
        category: input.category,
        color: input.color,
        icon: input.icon,
        target_days_per_week: input.targetDaysPerWeek,
      })
      .select(HABIT_COLUMNS)
      .single();
    if (error) fail(error, 'createHabit');
    return toHabitRow(data as unknown as HabitRow);
  }

  async updateHabit(habitId: string, patch: HabitPatch): Promise<HabitRow | null> {
    const { data, error } = await this.client
      .from('habits')
      .update(patch)
      .eq('id', habitId)
      .eq('user_id', this.userId)
      .select(HABIT_COLUMNS)
      .maybeSingle();
    if (error) {
      if (error.code === '22P02') return null;
      fail(error, 'updateHabit');
    }
    return data ? toHabitRow(data as unknown as HabitRow) : null;
  }

  async setHabitArchived(habitId: string, archivedAt: string | null): Promise<HabitRow | null> {
    const nowIso = new Date().toISOString();
    const { data, error } = await this.client
      .from('habits')
      .update({ archived_at: archivedAt, updated_at: nowIso })
      .eq('id', habitId)
      .eq('user_id', this.userId)
      .select(HABIT_COLUMNS)
      .maybeSingle();
    if (error) {
      if (error.code === '22P02') return null;
      fail(error, 'setHabitArchived');
    }
    return data ? toHabitRow(data as unknown as HabitRow) : null;
  }

  async deleteHabit(habitId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('habits')
      .delete()
      .eq('id', habitId)
      .eq('user_id', this.userId)
      .select('id');
    if (error) {
      if (error.code === '22P02') return false;
      fail(error, 'deleteHabit');
    }
    return (data?.length ?? 0) > 0;
  }

  async listLogs(): Promise<LogEntry[]> {
    const result: LogEntry[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await this.client
        .from('habit_logs')
        .select('habit_id, completed_date, created_at')
        .eq('user_id', this.userId)
        .order('completed_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (error) fail(error, 'listLogs');
      const page = (data ?? []) as unknown as LogEntry[];
      for (const row of page) {
        result.push({
          habit_id: row.habit_id,
          completed_date: row.completed_date,
          created_at: iso(row.created_at),
        });
      }
      if (page.length < PAGE_SIZE) break;
    }
    return result;
  }

  async listHabitDates(habitId: string): Promise<string[]> {
    const dates: string[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await this.client
        .from('habit_logs')
        .select('completed_date')
        .eq('habit_id', habitId)
        .eq('user_id', this.userId)
        .order('completed_date', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (error) fail(error, 'listHabitDates');
      const page = (data ?? []) as unknown as Array<{ completed_date: string }>;
      for (const row of page) dates.push(row.completed_date);
      if (page.length < PAGE_SIZE) break;
    }
    return dates;
  }

  async getHabitStreak(habitId: string, today: string): Promise<number> {
    const { data, error } = await this.client.rpc('get_habit_streak', {
      p_habit_id: habitId,
      p_today: today,
    });
    if (error) fail(error, 'getHabitStreak');
    return typeof data === 'number' ? data : Number(data ?? 0);
  }

  async hasLog(habitId: string, date: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('habit_logs')
      .select('id')
      .eq('habit_id', habitId)
      .eq('user_id', this.userId)
      .eq('completed_date', date)
      .maybeSingle();
    if (error) fail(error, 'hasLog');
    return Boolean(data);
  }

  async addLog(habitId: string, date: string): Promise<void> {
    const { error } = await this.client
      .from('habit_logs')
      .insert({ habit_id: habitId, user_id: this.userId, completed_date: date });
    // Гонка двух одновременных отметок: запись уже существует — результат тот же.
    if (error && error.code !== UNIQUE_VIOLATION) fail(error, 'addLog');
  }

  async removeLog(habitId: string, date: string): Promise<void> {
    const { error } = await this.client
      .from('habit_logs')
      .delete()
      .eq('habit_id', habitId)
      .eq('user_id', this.userId)
      .eq('completed_date', date);
    if (error) fail(error, 'removeLog');
  }

  async listAchievements(): Promise<AchievementRow[]> {
    const { data, error } = await this.client
      .from('achievements')
      .select(ACHIEVEMENT_COLUMNS)
      .eq('user_id', this.userId);
    if (error) fail(error, 'listAchievements');
    return ((data ?? []) as unknown as AchievementRow[]).map((r) => ({
      ...r,
      unlocked_at: iso(r.unlocked_at),
    }));
  }

  async unlockAchievement(code: string): Promise<AchievementRow | null> {
    const { error } = await this.client
      .from('achievements')
      .upsert(
        { user_id: this.userId, achievement_code: code },
        { onConflict: 'user_id,achievement_code', ignoreDuplicates: true },
      );
    if (error) fail(error, 'unlockAchievement');

    const { data, error: selectError } = await this.client
      .from('achievements')
      .select(ACHIEVEMENT_COLUMNS)
      .eq('user_id', this.userId)
      .eq('achievement_code', code)
      .maybeSingle();
    if (selectError) fail(selectError, 'unlockAchievement.select');
    if (!data) return null;
    const row = data as unknown as AchievementRow;
    return { ...row, unlocked_at: iso(row.unlocked_at) };
  }
}

export interface SupabaseFactoryOptions {
  url: string;
  publishableKey: string;
  fetch?: typeof fetch;
}

export function createSupabaseRepositoryFactory(
  options: SupabaseFactoryOptions,
): RepositoryFactory {
  return {
    forUser({ userId, accessToken }: RepositoryContext): Repository {
      const client = createClient(options.url, options.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: {
          headers: { Authorization: `Bearer ${accessToken}` },
          ...(options.fetch ? { fetch: options.fetch } : {}),
        },
      });
      return new SupabaseRepository(client, userId);
    },
  };
}
