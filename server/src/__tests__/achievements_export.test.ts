import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDatabase } from '../db/database.js';
import type { AchievementItem, AchievementRow } from '../types/index.js';

const FIXED_TODAY = '2026-12-13'; // Sunday (Mon Dec 7 .. Sun Dec 13)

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

describe('Achievements & CSV Export API (/api/achievements, /api/export)', () => {
  let db: DatabaseSync;
  let app: ReturnType<typeof createApp>;
  let tokenA: string;
  let userIdA: string;

  beforeEach(async () => {
    db = createDatabase(':memory:');
    app = createApp(db, {
      jwtSecret: 'test-jwt-secret',
      getToday: () => FIXED_TODAY,
    });
    const userA = await registerUser(app, 'Алиса', 'alice@example.com');
    tokenA = userA.token;
    userIdA = userA.userId;
  });

  afterEach(() => {
    db.close();
  });

  it('returns 401 without JWT for /api/achievements and /api/export', async () => {
    const achRes = await request(app).get('/api/achievements');
    expect(achRes.status).toBe(401);
    expect(achRes.body.code).toBe('UNAUTHORIZED');

    const expRes = await request(app).get('/api/export');
    expect(expRes.status).toBe(401);
    expect(expRes.body.code).toBe('UNAUTHORIZED');
  });

  it('returns 400 INVALID_DATE when ?today query parameter is malformed or non-existent', async () => {
    for (const badDate of ['2026-02-30', 'not-a-date', '13-12-2026']) {
      const achRes = await request(app)
        .get(`/api/achievements?today=${encodeURIComponent(badDate)}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(achRes.status).toBe(400);
      expect(achRes.body.code).toBe('INVALID_DATE');

      const expRes = await request(app)
        .get(`/api/export?today=${encodeURIComponent(badDate)}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(expRes.status).toBe(400);
      expect(expRes.body.code).toBe('INVALID_DATE');
    }
  });

  it('returns initial locked state for a brand new user and empty CSV with header only', async () => {
    const achRes = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(achRes.status).toBe(200);
    expect(achRes.body.summary).toEqual({
      unlockedCount: 0,
      totalCount: 8,
      completionPercentage: 0,
    });

    const items = achRes.body.achievements as AchievementItem[];
    expect(items).toHaveLength(8);
    expect(items.map((a) => a.code)).toEqual([
      'first_habit',
      'first_checkin',
      'habit_collector',
      'streak_3',
      'streak_7',
      'streak_30',
      'perfect_week',
      'completions_50',
    ]);

    for (const item of items) {
      expect(item.unlocked).toBe(false);
      expect(item.unlockedAt).toBeNull();
      expect(item.progress).toBe(0);
      expect(item.percentage).toBe(0);
    }

    expect(achRes.body.monthlyHeatmap).toHaveLength(30);
    expect(achRes.body.monthlyHeatmap[0].date).toBe('2026-11-14');
    expect(achRes.body.monthlyHeatmap[29].date).toBe(FIXED_TODAY);

    const expRes = await request(app)
      .get('/api/export')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(expRes.status).toBe(200);
    expect(expRes.headers['content-type']).toContain('text/csv');
    expect(expRes.headers['content-disposition']).toBe(
      `attachment; filename="habits-export-${FIXED_TODAY}.csv"`,
    );
    expect(expRes.text).toBe(
      'completed_date,habit_id,habit_title,category,target_days_per_week,logged_at\n',
    );
  });

  it('unlocks achievements, persists unlockedAt in DB, and computes progress, percentage & monthlyHeatmap', async () => {
    // 1. Create two habits -> unlocks first_habit, updates habit_collector progress (2/5 = 40%)
    const h1Res = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Бег по утрам',
        category: 'sport',
        targetDaysPerWeek: 7,
      });
    const h1Id = h1Res.body.habit.id as string;

    const h2Res = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Медитация',
        category: 'mindfulness',
        targetDaysPerWeek: 2,
      });
    const h2Id = h2Res.body.habit.id as string;

    const afterCreateRes = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(afterCreateRes.status).toBe(200);

    const afterCreateMap = new Map<string, AchievementItem>(
      (afterCreateRes.body.achievements as AchievementItem[]).map((a) => [a.code, a]),
    );

    const firstHabitFirstUnlock = afterCreateMap.get('first_habit')!;
    expect(firstHabitFirstUnlock.unlocked).toBe(true);
    expect(typeof firstHabitFirstUnlock.unlockedAt).toBe('string');
    expect(firstHabitFirstUnlock.progress).toBe(1);
    expect(firstHabitFirstUnlock.percentage).toBe(100);

    expect(afterCreateMap.get('habit_collector')).toMatchObject({
      unlocked: false,
      unlockedAt: null,
      progress: 2,
      target: 5,
      percentage: 40,
    });

    // 2. Check in h1 for all 7 days of week Mon Dec 7 .. Sun Dec 13 (streak 7 + 100% weekly target)
    // and h2 for 1 day (50% of its target 2) -> perfect_week should be 75% (locked), streak_7 unlocked!
    const weekDates = [
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ];
    for (const d of weekDates) {
      await request(app)
        .post(`/api/habits/${h1Id}/toggle`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ date: d });
    }

    await request(app)
      .post(`/api/habits/${h2Id}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-10' });

    const midRes = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(midRes.status).toBe(200);

    const midMap = new Map<string, AchievementItem>(
      (midRes.body.achievements as AchievementItem[]).map((a) => [a.code, a]),
    );

    // first_habit unlockedAt must remain identical across repeated requests
    expect(midMap.get('first_habit')!.unlockedAt).toBe(firstHabitFirstUnlock.unlockedAt);
    expect(midMap.get('first_checkin')!.unlocked).toBe(true);
    expect(midMap.get('streak_3')!.unlocked).toBe(true);
    expect(midMap.get('streak_7')!.unlocked).toBe(true);
    expect(midMap.get('streak_30')).toMatchObject({
      unlocked: false,
      progress: 7,
      target: 30,
      percentage: 23,
    });
    // h1: 7/7 = 1.0, h2: 1/2 = 0.5 -> average 0.75 -> 75%
    expect(midMap.get('perfect_week')).toMatchObject({
      unlocked: false,
      progress: 75,
      target: 100,
      percentage: 75,
    });
    expect(midMap.get('completions_50')).toMatchObject({
      unlocked: false,
      progress: 8,
      target: 50,
      percentage: 16,
    });

    // 3. Complete h2 a second time in the same week -> unlocks perfect_week!
    await request(app)
      .post(`/api/habits/${h2Id}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-12' });

    const finalRes = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(finalRes.status).toBe(200);

    const finalMap = new Map<string, AchievementItem>(
      (finalRes.body.achievements as AchievementItem[]).map((a) => [a.code, a]),
    );

    expect(finalMap.get('perfect_week')).toMatchObject({
      unlocked: true,
      progress: 100,
      target: 100,
      percentage: 100,
    });
    expect(typeof finalMap.get('perfect_week')!.unlockedAt).toBe('string');

    // Summary: 5 unlocked out of 8 (first_habit, first_checkin, streak_3, streak_7, perfect_week) -> 63%
    expect(finalRes.body.summary).toEqual({
      unlockedCount: 5,
      totalCount: 8,
      completionPercentage: 63,
    });

    // Verify DB rows persisted in achievements table
    const dbRows = db
      .prepare('SELECT id, user_id, achievement_code, unlocked_at FROM achievements WHERE user_id = ?')
      .all(userIdA) as unknown as AchievementRow[];
    expect(dbRows).toHaveLength(5);

    // Repeat GET and ensure unlockedAt timestamps are strictly preserved
    const repeatRes = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${tokenA}`);
    const repeatMap = new Map<string, AchievementItem>(
      (repeatRes.body.achievements as AchievementItem[]).map((a) => [a.code, a]),
    );
    expect(repeatMap.get('perfect_week')!.unlockedAt).toBe(
      finalMap.get('perfect_week')!.unlockedAt,
    );
    expect(repeatMap.get('streak_7')!.unlockedAt).toBe(midMap.get('streak_7')!.unlockedAt);

    // Verify monthlyHeatmap has 30 days and reflects completions
    expect(finalRes.body.monthlyHeatmap).toHaveLength(30);
    const dec12Cell = finalRes.body.monthlyHeatmap.find(
      (d: { date: string }) => d.date === '2026-12-12',
    );
    expect(dec12Cell).toMatchObject({
      date: '2026-12-12',
      count: 2,
      totalHabits: 2,
      level: 4,
    });

    // Cascade delete user removes achievements rows
    db.prepare('DELETE FROM users WHERE id = ?').run(userIdA);
    const remainingAch = db
      .prepare('SELECT COUNT(*) AS cnt FROM achievements WHERE user_id = ?')
      .get(userIdA) as { cnt: number };
    expect(remainingAch.cnt).toBe(0);
  });

  it('exports CSV history with RFC 4180 escaping for commas and double quotes', async () => {
    const trickyTitle = 'Чтение, конспект "Глава 1"';
    const normalTitle = 'Вода 2 литра';

    const h1 = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: trickyTitle,
        category: 'learning',
        targetDaysPerWeek: 5,
      });
    const h1Id = h1.body.habit.id as string;

    const h2 = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: normalTitle,
        category: 'health',
        targetDaysPerWeek: 7,
      });
    const h2Id = h2.body.habit.id as string;

    await request(app)
      .post(`/api/habits/${h1Id}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-12' });
    await request(app)
      .post(`/api/habits/${h2Id}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-12' });
    await request(app)
      .post(`/api/habits/${h1Id}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: '2026-12-13' });

    const expRes = await request(app)
      .get('/api/export?today=2026-12-13')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(expRes.status).toBe(200);
    expect(expRes.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(expRes.headers['content-disposition']).toBe(
      'attachment; filename="habits-export-2026-12-13.csv"',
    );

    const lines = expRes.text.trimEnd().split('\n');
    expect(lines).toHaveLength(4); // header + 3 log rows
    expect(lines[0]).toBe(
      'completed_date,habit_id,habit_title,category,target_days_per_week,logged_at',
    );

    // Ordered by completed_date DESC, h.title ASC:
    // Row 1: 2026-12-13, h1 ("Чтение, конспект ""Глава 1""")
    expect(lines[1]).toContain(
      `2026-12-13,${h1Id},"Чтение, конспект ""Глава 1""",learning,5,`,
    );
    // Row 2: 2026-12-12, "Вода 2 литра" (В comes before Ч alphabetically)
    expect(lines[2]).toContain(`2026-12-12,${h2Id},Вода 2 литра,health,7,`);
    // Row 3: 2026-12-12, h1
    expect(lines[3]).toContain(
      `2026-12-12,${h1Id},"Чтение, конспект ""Глава 1""",learning,5,`,
    );

    // Requesting earlier ?today=2026-12-12 excludes 2026-12-13 log
    const filteredRes = await request(app)
      .get('/api/export?today=2026-12-12')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(filteredRes.status).toBe(200);
    expect(filteredRes.headers['content-disposition']).toBe(
      'attachment; filename="habits-export-2026-12-12.csv"',
    );
    const filteredLines = filteredRes.text.trimEnd().split('\n');
    expect(filteredLines).toHaveLength(3);
  });

  it('strictly isolates achievements and CSV exports between users', async () => {
    const hA = await request(app)
      .post('/api/habits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Секретная привычка Алисы',
        category: 'work',
        targetDaysPerWeek: 1,
      });
    const habitIdA = hA.body.habit.id as string;

    await request(app)
      .post(`/api/habits/${habitIdA}/toggle`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ date: FIXED_TODAY });

    // Trigger unlock for Alice
    const aliceAch = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(aliceAch.body.summary.unlockedCount).toBe(3); // first_habit, first_checkin, perfect_week

    // Register Bob
    const userB = await registerUser(app, 'Боб', 'bob@example.com');
    const tokenB = userB.token;

    // Bob sees 0 unlocked achievements
    const bobAch = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobAch.status).toBe(200);
    expect(bobAch.body.summary).toEqual({
      unlockedCount: 0,
      totalCount: 8,
      completionPercentage: 0,
    });

    // Bob's CSV export contains only the header, none of Alice's habits/logs
    const bobCsv = await request(app)
      .get('/api/export')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobCsv.status).toBe(200);
    expect(bobCsv.text).toBe(
      'completed_date,habit_id,habit_title,category,target_days_per_week,logged_at\n',
    );
    expect(bobCsv.text).not.toContain('Секретная привычка Алисы');
  });
});
