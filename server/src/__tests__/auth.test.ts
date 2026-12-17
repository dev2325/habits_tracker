import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createSqliteRepositoryFactory } from '../db/sqliteRepository.js';
import { createTestContext, type TestContext } from './testUtils.js';

describe('Auth API (/api/auth) with Supabase token verification', () => {
  let ctx: TestContext;

  beforeEach(() => {
    ctx = createTestContext(() => '2026-12-08');
  });

  afterEach(() => {
    ctx.db.close();
  });

  it('responds with health ok', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('no longer exposes custom register/login endpoints', async () => {
    const reg = await request(ctx.app).post('/api/auth/register').send({});
    const login = await request(ctx.app).post('/api/auth/login').send({});
    expect(reg.status).toBe(404);
    expect(login.status).toBe(404);
  });

  it('returns sanitized profile for /api/auth/me with valid token', async () => {
    const { token, userId } = ctx.addUser('Иван', 'Ivan@Example.com');

    const res = await request(ctx.app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: userId, email: 'ivan@example.com', name: 'Иван' });
    expect(res.body.user.password_hash).toBeUndefined();
  });

  it('returns 401 without header, with malformed header, empty or invalid token', async () => {
    const noAuth = await request(ctx.app).get('/api/auth/me');
    expect(noAuth.status).toBe(401);
    expect(noAuth.body.code).toBe('UNAUTHORIZED');

    const empty = await request(ctx.app).get('/api/auth/me').set('Authorization', 'Bearer ');
    expect(empty.status).toBe(401);

    const bad = await request(ctx.app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(bad.status).toBe(401);
    expect(bad.body.code).toBe('INVALID_TOKEN');
  });

  it('returns 401 USER_NOT_FOUND when token is valid but the profile row is missing', async () => {
    const { token, userId } = ctx.addUser('Мария', 'maria@example.com');
    const app = createApp(
      {
        verifyToken: async () => ({ sub: userId, email: 'maria@example.com' }),
        repositories: createSqliteRepositoryFactory(ctx.db),
      },
      { getToday: () => '2026-12-08' },
    );
    ctx.db.prepare('DELETE FROM users WHERE id = ?').run(userId);

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('USER_NOT_FOUND');
  });

  it('updates and clears avatarUrl via PATCH /api/auth/avatar with Zod validation', async () => {
    const { token, userId } = ctx.addUser('Иван', 'ivan@example.com');
    const url = `https://example.supabase.co/storage/v1/object/public/avatars/${userId}/avatar?v=1`;

    const unauth = await request(ctx.app).patch('/api/auth/avatar').send({ avatarUrl: url });
    expect(unauth.status).toBe(401);

    const invalid = await request(ctx.app)
      .patch('/api/auth/avatar')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarUrl: 'javascript:alert(1)' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe('VALIDATION_ERROR');

    const updated = await request(ctx.app)
      .patch('/api/auth/avatar')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarUrl: url });
    expect(updated.status).toBe(200);
    expect(updated.body.user.avatarUrl).toBe(url);

    const me = await request(ctx.app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.body.user.avatarUrl).toBe(url);

    const cleared = await request(ctx.app)
      .patch('/api/auth/avatar')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarUrl: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.user.avatarUrl).toBeNull();
  });
});
