import type { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDatabase } from '../db/database.js';

describe('Auth API (/api/auth)', () => {
  let db: DatabaseSync;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = createDatabase(':memory:');
    app = createApp(db, {
      jwtSecret: 'test-jwt-secret',
      getToday: () => '2026-12-08',
    });
  });

  afterEach(() => {
    db.close();
  });

  it('responds with health ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('registers a new user and returns JWT + sanitized profile', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Алексей',
      email: 'Alex@Example.com',
      password: 'password123',
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.user).toMatchObject({
      name: 'Алексей',
      email: 'alex@example.com',
    });
    expect(res.body.user.password_hash).toBeUndefined();
    expect(res.body.user.password).toBeUndefined();
  });

  it('rejects duplicate email registration with 409 Conflict', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Анна',
      email: 'anna@example.com',
      password: 'password123',
    });

    const dup = await request(app).post('/api/auth/register').send({
      name: 'Анна Вторая',
      email: 'ANNA@example.com',
      password: 'password456',
    });

    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('EMAIL_EXISTS');
  });

  it('validates registration payload and returns 400 on weak/invalid input', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'А',
      email: 'not-an-email',
      password: '123',
    });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('logs in with valid credentials and rejects wrong password with 401', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Мария',
      email: 'maria@example.com',
      password: 'secretpassword',
    });

    const okRes = await request(app).post('/api/auth/login').send({
      email: 'maria@example.com',
      password: 'secretpassword',
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.token).toBeTypeOf('string');
    expect(okRes.body.user.email).toBe('maria@example.com');

    const badPass = await request(app).post('/api/auth/login').send({
      email: 'maria@example.com',
      password: 'wrongpassword',
    });
    expect(badPass.status).toBe(401);
    expect(badPass.body.code).toBe('INVALID_CREDENTIALS');

    const unknownEmail = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.com',
      password: 'secretpassword',
    });
    expect(unknownEmail.status).toBe(401);
  });

  it('returns profile for /api/auth/me with valid token and 401 without/invalid token', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Иван',
      email: 'ivan@example.com',
      password: 'password123',
    });
    const token = reg.body.token as string;

    const meOk = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meOk.status).toBe(200);
    expect(meOk.body.user.email).toBe('ivan@example.com');

    const meNoAuth = await request(app).get('/api/auth/me');
    expect(meNoAuth.status).toBe(401);

    const meBadToken = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(meBadToken.status).toBe(401);
  });
});
