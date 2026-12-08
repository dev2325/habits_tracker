import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDatabase } from '../db/database.js';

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
});
