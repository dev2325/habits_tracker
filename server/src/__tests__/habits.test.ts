import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDatabase } from '../db/database.js';
import type { AchievementItem } from '../types/index.js';

const FIXED_TODAY = '2026-12-08';

async function registerUser(
  app: ReturnType<typeof createApp>,
  name: string,
  email: string,
): Promise<{ token: string; userId: string }> {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'password123',
  });
  return {
    token: res.body.token as string,
    userId: res.body.user.id as string,
  };
}

describe('Habits & Stats API (/api/habits, /api/stats)', () => {
  let db: DatabaseSync;
  let app: ReturnType<typeof createApp>;
  let tokenA: string;

  beforeEach(async () => {
    db = createDatabase(':memory:');
    app = createApp(db, {
      jwtSecret: 'test-jwt-secret',
      getToday: () => FIXED_TODAY,
    });
    const userA = await registerUser(app, 'Алиса', 'alice@example.com');
    tokenA = userA.token;
  });

  afterEach(() => {
    db.close();
  });

  it('rejects unauthenticated requests to /api/habits and /api/stats/overview', async () => {
    const habitsRes = await request(app).get('/api/habits');
    expect(habitsRes.status).toBe(401);

    const statsRes = await request(app).get('/api/stats/overview');
    expect(statsRes.status).toBe(401);
  });

  it('supports full CRUD lifecycle for habits', async () => {
    // Create
    const createRes = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Утренняя зарядка',
        description: '15 минут разминки',
        category: 'sport',
        color: '#f97316',
        icon: 'flame',
        targetDaysPerWeek: 5,
      });

    expect(createRes.status).toBe(201);
    const habitId = createRes.body.habit.id as string;
    expect(createRes.body.habit).toMatchObject({
      title: 'Утренняя зарядка',
      category: 'sport',
      targetDaysPerWeek: 5,
      currentStreak: 0,
      bestStreak: 0,
      completedToday: false,
    });

    // Read list
    const listRes = await request(app)
      .get('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.habits).toHaveLength(1);
    expect(listRes.body.habits[0].id).toBe(habitId);

    // Update
    const patchRes = await request(app)
      .patch(`/api/habits/${habitId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Зарядка и растяжка',
        targetDaysPerWeek: 6,
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.habit.title).toBe('Зарядка и растяжка');
    expect(patchRes.body.habit.targetDaysPerWeek).toBe(6);

    // Delete
    const deleteRes = await request(app)
      .delete(`/api/habits/${habitId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.deleted).toBe(true);

    const afterDelete = await request(app)
      .get('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(afterDelete.body.habits).toHaveLength(0);
  });

  it('validates habit creation fields', async () => {
    const res = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: '   ',
        color: 'red',
        targetDaysPerWeek: 9,
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('toggles completions, computes streaks, rejects future dates, and cascades delete', async () => {
    const createRes = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Чтение 30 минут',
        category: 'learning',
        targetDaysPerWeek: 7,
      });
    const habitId = createRes.body.habit.id as string;

    // Reject future date
    const futureRes = await request(app)
      .post(`/api/habits/${habitId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-09' });
    expect(futureRes.status).toBe(400);
    expect(futureRes.body.code).toBe('FUTURE_DATE');

    // Reject invalid date
    const invalidDateRes = await request(app)
      .post(`/api/habits/${habitId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-02-30' });
    expect(invalidDateRes.status).toBe(400);

    // Toggle 3 consecutive days: Dec 6, Dec 7, Dec 8
    await request(app)
      .post(`/api/habits/${habitId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-06' });
    await request(app)
      .post(`/api/habits/${habitId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-07' });
    const day3 = await request(app)
      .post(`/api/habits/${habitId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-08' });

    expect(day3.status).toBe(200);
    expect(day3.body.completed).toBe(true);
    expect(day3.body.habit.currentStreak).toBe(3);
    expect(day3.body.habit.bestStreak).toBe(3);
    expect(day3.body.habit.completedToday).toBe(true);

    // Toggle today OFF -> streak preserved at 2 (Dec 6 & Dec 7)
    const uncheck = await request(app)
      .post(`/api/habits/${habitId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-08' });
    expect(uncheck.status).toBe(200);
    expect(uncheck.body.completed).toBe(false);
    expect(uncheck.body.habit.completedToday).toBe(false);
    expect(uncheck.body.habit.currentStreak).toBe(2);

    // Delete habit -> cascade removes habit_logs
    await request(app)
      .delete(`/api/habits/${habitId}`)
      .set('Authorization', `Bearer ${tokenA}`);

    const remainingLogs = db
      .prepare('SELECT COUNT(*) as cnt FROM habit_logs WHERE habit_id = ?')
      .get(habitId) as { cnt: number };
    expect(remainingLogs.cnt).toBe(0);
  });

  it('computes /api/stats/overview accurately', async () => {
    const h1 = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Вода 2л', category: 'health', targetDaysPerWeek: 7 });
    const h2 = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Медитация', category: 'mindfulness', targetDaysPerWeek: 5 });

    const id1 = h1.body.habit.id as string;
    const id2 = h2.body.habit.id as string;

    // Complete h1 for 3 days including today
    await request(app)
      .post(`/api/habits/${id1}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-06' });
    await request(app)
      .post(`/api/habits/${id1}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-07' });
    await request(app)
      .post(`/api/habits/${id1}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-08' });

    // Complete h2 yesterday only
    await request(app)
      .post(`/api/habits/${id2}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-07' });

    const statsRes = await request(app)
      .get('/api/stats/overview')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(statsRes.status).toBe(200);
    expect(statsRes.body.kpi).toMatchObject({
      totalHabits: 2,
      completedToday: 1,
      todayRate: 50,
      bestStreak: 3,
      totalCompletions: 4,
    });
    expect(statsRes.body.heatmap).toHaveLength(84);
    expect(statsRes.body.weekdayBreakdown).toHaveLength(7);
    expect(statsRes.body.categoryBreakdown).toHaveLength(2);
    expect(statsRes.body.habitRankings).toHaveLength(2);
    expect(statsRes.body.habitRankings[0].id).toBe(id1);
  });

  it('strictly isolates data between different users', async () => {
    const created = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Приватная привычка Алисы', category: 'work' });
    const aliceHabitId = created.body.habit.id as string;

    await request(app)
      .post(`/api/habits/${aliceHabitId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: FIXED_TODAY });

    const userB = await registerUser(app, 'Боб', 'bob@example.com');
    const tokenB = userB.token;

    // Bob sees empty list
    const bobList = await request(app)
      .get('/api/habits')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobList.status).toBe(200);
    expect(bobList.body.habits).toHaveLength(0);

    // Bob cannot patch, toggle, or delete Alice's habit
    const bobPatch = await request(app)
      .patch(`/api/habits/${aliceHabitId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: 'Взлом' });
    expect(bobPatch.status).toBe(404);

    const bobToggle = await request(app)
      .post(`/api/habits/${aliceHabitId}/toggle`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ date: FIXED_TODAY });
    expect(bobToggle.status).toBe(404);

    const bobDelete = await request(app)
      .delete(`/api/habits/${aliceHabitId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobDelete.status).toBe(404);

    // Bob's stats are completely empty
    const bobStats = await request(app)
      .get('/api/stats/overview')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobStats.status).toBe(200);
    expect(bobStats.body.kpi.totalHabits).toBe(0);
    expect(bobStats.body.kpi.totalCompletions).toBe(0);
  });

  it('idempotently migrates an existing file SQLite DB lacking archived_at without losing rows', () => {
    const tempDbPath = path.join(
      os.tmpdir(),
      `habits-tracker-migration-${crypto.randomUUID()}.db`,
    );
    let activeDb: DatabaseSync | null = null;

    try {
      // 1. Create a legacy database schema WITHOUT archived_at
      activeDb = new DatabaseSync(tempDbPath);
      activeDb.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE habits (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL DEFAULT 'other',
          color TEXT NOT NULL DEFAULT '#10b981',
          icon TEXT NOT NULL DEFAULT 'sparkles',
          target_days_per_week INTEGER NOT NULL DEFAULT 7,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
      `);

      activeDb
        .prepare(
          `INSERT INTO users (id, email, name, password_hash, created_at)
           VALUES ('u-legacy', 'legacy@example.com', 'Legacy User', 'hash', '2026-01-01T00:00:00.000Z')`,
        )
        .run();

      activeDb
        .prepare(
          `INSERT INTO habits (
             id, user_id, title, description, category, color, icon,
             target_days_per_week, created_at, updated_at
           ) VALUES (
             'h-legacy', 'u-legacy', 'Старая привычка', 'До миграции', 'health',
             '#10b981', 'heart', 5, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'
           )`,
        )
        .run();

      const beforeCols = activeDb
        .prepare('PRAGMA table_info(habits)')
        .all() as Array<{ name: string }>;
      expect(beforeCols.some((c) => c.name === 'archived_at')).toBe(false);

      activeDb.close();
      activeDb = null;

      // 2. Run createDatabase on the existing file -> should add archived_at column
      activeDb = createDatabase(tempDbPath);
      const afterCols = activeDb
        .prepare('PRAGMA table_info(habits)')
        .all() as Array<{ name: string }>;
      expect(afterCols.some((c) => c.name === 'archived_at')).toBe(true);

      const migratedRow = activeDb
        .prepare('SELECT id, title, archived_at FROM habits WHERE id = ?')
        .get('h-legacy') as { id: string; title: string; archived_at: string | null } | undefined;

      expect(migratedRow).toEqual({
        id: 'h-legacy',
        title: 'Старая привычка',
        archived_at: null,
      });

      activeDb.close();
      activeDb = null;

      // 3. Re-opening again is idempotent (no duplicate column error)
      activeDb = createDatabase(tempDbPath);
      const countRow = activeDb
        .prepare('SELECT COUNT(*) AS cnt FROM habits')
        .get() as { cnt: number };
      expect(countRow.cnt).toBe(1);
    } finally {
      if (activeDb) {
        activeDb.close();
      }
      for (const suffix of ['', '-wal', '-shm']) {
        fs.rmSync(`${tempDbPath}${suffix}`, { force: true });
      }
    }
  });

  it('supports archiving, status filtering, toggle lock while archived, and restoring without losing history', async () => {
    const activeCreate = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Активная привычка', category: 'health', targetDaysPerWeek: 7 });
    const activeId = activeCreate.body.habit.id as string;
    expect(activeCreate.body.habit.isArchived).toBe(false);
    expect(activeCreate.body.habit.archivedAt).toBeNull();

    const targetCreate = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Вечерний бег', category: 'sport', targetDaysPerWeek: 4 });
    const targetId = targetCreate.body.habit.id as string;

    // Check in two consecutive days before archiving
    await request(app)
      .post(`/api/habits/${targetId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-07' });
    await request(app)
      .post(`/api/habits/${targetId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: FIXED_TODAY });

    // Archive the habit
    const archiveRes = await request(app)
      .patch(`/api/habits/${targetId}/archive`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.habit).toMatchObject({
      id: targetId,
      isArchived: true,
      currentStreak: 2,
      bestStreak: 2,
      totalCompletions: 2,
    });
    expect(typeof archiveRes.body.habit.archivedAt).toBe('string');
    const firstArchivedAt = archiveRes.body.habit.archivedAt as string;

    // Archiving an already archived habit is idempotent and preserves archivedAt
    const archiveAgainRes = await request(app)
      .patch(`/api/habits/${targetId}/archive`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(archiveAgainRes.status).toBe(200);
    expect(archiveAgainRes.body.habit.isArchived).toBe(true);
    expect(archiveAgainRes.body.habit.archivedAt).toBe(firstArchivedAt);

    // Default GET /api/habits returns only active habits
    const defaultList = await request(app)
      .get('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(defaultList.status).toBe(200);
    expect(defaultList.body.habits.map((h: { id: string }) => h.id)).toEqual([activeId]);

    // Explicit ?status=active
    const activeList = await request(app)
      .get('/api/habits?status=active')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(activeList.status).toBe(200);
    expect(activeList.body.habits.map((h: { id: string }) => h.id)).toEqual([activeId]);

    // ?status=archived
    const archivedList = await request(app)
      .get('/api/habits?status=archived')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(archivedList.status).toBe(200);
    expect(archivedList.body.habits.map((h: { id: string }) => h.id)).toEqual([targetId]);
    expect(archivedList.body.habits[0].isArchived).toBe(true);

    // ?status=all
    const allList = await request(app)
      .get('/api/habits?status=all')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(allList.status).toBe(200);
    expect(allList.body.habits).toHaveLength(2);

    // Invalid ?status=foo -> 400 VALIDATION_ERROR
    const invalidStatus = await request(app)
      .get('/api/habits?status=foo')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(invalidStatus.status).toBe(400);
    expect(invalidStatus.body.code).toBe('VALIDATION_ERROR');

    // Toggling an archived habit is rejected with 400 HABIT_ARCHIVED
    const toggleArchived = await request(app)
      .post(`/api/habits/${targetId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-06' });
    expect(toggleArchived.status).toBe(400);
    expect(toggleArchived.body.code).toBe('HABIT_ARCHIVED');

    // Restore the habit
    const restoreRes = await request(app)
      .patch(`/api/habits/${targetId}/restore`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.habit).toMatchObject({
      id: targetId,
      isArchived: false,
      archivedAt: null,
      currentStreak: 2,
      bestStreak: 2,
      totalCompletions: 2,
    });

    // After restore, toggling works again and extends the streak
    const toggleRestored = await request(app)
      .post(`/api/habits/${targetId}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-06' });
    expect(toggleRestored.status).toBe(200);
    expect(toggleRestored.body.completed).toBe(true);
    expect(toggleRestored.body.habit.currentStreak).toBe(3);
    expect(toggleRestored.body.habit.totalCompletions).toBe(3);
  });

  it('returns 404 HABIT_NOT_FOUND to another user for archive, restore, and toggle on an archived habit', async () => {
    const created = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Архивная привычка Алисы', category: 'mindfulness' });
    const aliceHabitId = created.body.habit.id as string;

    const userB = await registerUser(app, 'Боб', 'bob-archive@example.com');
    const tokenB = userB.token;

    // Bob cannot archive Alice's active habit
    const bobArchive = await request(app)
      .patch(`/api/habits/${aliceHabitId}/archive`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobArchive.status).toBe(404);
    expect(bobArchive.body.code).toBe('HABIT_NOT_FOUND');

    // Alice archives her habit
    const aliceArchive = await request(app)
      .patch(`/api/habits/${aliceHabitId}/archive`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(aliceArchive.status).toBe(200);

    // Bob attempting to toggle Alice's archived habit gets 404 HABIT_NOT_FOUND (not 400 HABIT_ARCHIVED)
    const bobToggleArchived = await request(app)
      .post(`/api/habits/${aliceHabitId}/toggle`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ date: FIXED_TODAY });
    expect(bobToggleArchived.status).toBe(404);
    expect(bobToggleArchived.body.code).toBe('HABIT_NOT_FOUND');

    // Bob attempting to restore Alice's archived habit gets 404 HABIT_NOT_FOUND
    const bobRestore = await request(app)
      .patch(`/api/habits/${aliceHabitId}/restore`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobRestore.status).toBe(404);
    expect(bobRestore.body.code).toBe('HABIT_NOT_FOUND');
  });

  it('excludes archived habits from active KPIs and perfect_week blocking while preserving history in stats, achievements, and CSV export', async () => {
    // FIXED_TODAY is Tuesday 2026-12-08 (current week started Monday 2026-12-07)
    // Habit 1: completed 4 consecutive days last week (2026-12-03..2026-12-06 -> bestStreak 4), 0/7 this week
    const h1Res = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Интенсивный кроссфит', category: 'sport', targetDaysPerWeek: 7 });
    const h1Id = h1Res.body.habit.id as string;

    for (const d of ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']) {
      await request(app)
        .post(`/api/habits/${h1Id}/toggle`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ date: d });
    }

    // Habit 2: target 2 days/week, completed both Monday 2026-12-07 and Tuesday 2026-12-08 (100% this week + today)
    const h2Res = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Чтение перед сном', category: 'learning', targetDaysPerWeek: 2 });
    const h2Id = h2Res.body.habit.id as string;

    for (const d of ['2026-12-07', '2026-12-08']) {
      await request(app)
        .post(`/api/habits/${h2Id}/toggle`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ date: d });
    }

    // Before archiving h1: h1 (0% this week) lowers todayRate/weeklyRate to 50% and blocks perfect_week
    const statsBefore = await request(app)
      .get('/api/stats/overview')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(statsBefore.body.kpi).toEqual({
      totalHabits: 2,
      completedToday: 1,
      todayRate: 50,
      weeklyRate: 50,
      bestStreak: 4,
      totalCompletions: 6,
    });

    const achBefore = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${tokenA}`);
    const achBeforeMap = new Map<string, AchievementItem>(
      (achBefore.body.achievements as AchievementItem[]).map((a) => [a.code, a]),
    );
    expect(achBeforeMap.get('streak_3')!.unlocked).toBe(true);
    expect(achBeforeMap.get('perfect_week')!.unlocked).toBe(false);

    // Archive h1
    await request(app)
      .patch(`/api/habits/${h1Id}/archive`)
      .set('Authorization', `Bearer ${tokenA}`);

    // Stats after archiving h1: active KPIs reflect only h2, while bestStreak (4) and totalCompletions (6) are preserved!
    const statsAfter = await request(app)
      .get('/api/stats/overview')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(statsAfter.status).toBe(200);
    expect(statsAfter.body.kpi).toEqual({
      totalHabits: 1,
      completedToday: 1,
      todayRate: 100,
      weeklyRate: 100,
      bestStreak: 4,
      totalCompletions: 6,
    });
    expect(statsAfter.body.habitRankings).toHaveLength(1);
    expect(statsAfter.body.habitRankings[0].id).toBe(h2Id);
    expect(statsAfter.body.categoryBreakdown).toHaveLength(1);
    expect(statsAfter.body.categoryBreakdown[0].category).toBe('learning');

    // Achievements after archiving h1: perfect_week is now unlocked, and cumulative progress/streaks are preserved!
    const achAfter = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(achAfter.status).toBe(200);
    const achAfterMap = new Map<string, AchievementItem>(
      (achAfter.body.achievements as AchievementItem[]).map((a) => [a.code, a]),
    );
    expect(achAfterMap.get('perfect_week')!.unlocked).toBe(true);
    expect(achAfterMap.get('streak_3')!.unlocked).toBe(true);
    expect(achAfterMap.get('habit_collector')!.progress).toBe(2);
    expect(achAfterMap.get('completions_50')!.progress).toBe(6);

    // CSV export preserves exact header and includes all 6 historical check-ins (including archived h1)
    const exportRes = await request(app)
      .get('/api/export')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(exportRes.status).toBe(200);
    const csvLines = exportRes.text.trimEnd().split('\n');
    expect(csvLines[0]).toBe(
      'completed_date,habit_id,habit_title,category,target_days_per_week,logged_at',
    );
    expect(csvLines).toHaveLength(7); // header + 6 logs (4 from archived h1 + 2 from active h2)
    expect(exportRes.text).toContain('Интенсивный кроссфит');
    expect(exportRes.text).toContain('Чтение перед сном');

    // Even if all habits are archived, unlocked perfect_week stays unlocked and weekdayBreakdown stays non-zero
    await request(app)
      .patch(`/api/habits/${h2Id}/archive`)
      .set('Authorization', `Bearer ${tokenA}`);

    const achAllArchived = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${tokenA}`);
    const achAllArchivedMap = new Map<string, AchievementItem>(
      (achAllArchived.body.achievements as AchievementItem[]).map((a) => [a.code, a]),
    );
    expect(achAllArchivedMap.get('perfect_week')!.unlocked).toBe(true);

    const statsAllArchived = await request(app)
      .get('/api/stats/overview')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(statsAllArchived.body.kpi.totalHabits).toBe(0);
    expect(statsAllArchived.body.kpi.bestStreak).toBe(4);
    expect(statsAllArchived.body.kpi.totalCompletions).toBe(6);
    expect(
      statsAllArchived.body.weekdayBreakdown.some((d: { rate: number }) => d.rate > 0),
    ).toBe(true);
  });
});
