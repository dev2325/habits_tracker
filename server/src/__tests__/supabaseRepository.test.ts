import { describe, expect, it } from 'vitest';
import { createSupabaseRepositoryFactory } from '../db/supabaseRepository.js';
import { createSupabaseTokenVerifier } from '../middleware/auth.js';
import { AppError } from '../types/index.js';

const URL_BASE = 'https://example-ref.supabase.co';
const KEY = 'sb_publishable_test_key';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'user.access.token';

interface Captured {
  url: URL;
  method: string;
  headers: Headers;
  body: string | null;
}

function createFakeFetch(
  respond: (req: Captured) => { status?: number; json: unknown },
): { fetch: typeof fetch; calls: Captured[] } {
  const calls: Captured[] = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const captured: Captured = {
      url: new URL(req.url),
      method: req.method,
      headers: req.headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? null : await req.text(),
    };
    calls.push(captured);
    const { status = 200, json } = respond(captured);
    return new Response(JSON.stringify(json), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetch: fakeFetch, calls };
}

const HABIT = {
  id: '22222222-2222-4222-8222-222222222222',
  user_id: USER_ID,
  title: 'Бег',
  description: '',
  category: 'sport',
  color: '#10b981',
  icon: 'sparkles',
  target_days_per_week: 5,
  archived_at: null,
  created_at: '2026-12-01T10:00:00+00:00',
  updated_at: '2026-12-01T10:00:00+00:00',
};

describe('SupabaseRepository (request-scoped client, RLS)', () => {
  it('sends publishable key as apikey and the USER token as Bearer, filters by user_id', async () => {
    const { fetch, calls } = createFakeFetch(() => ({ json: [HABIT] }));
    const repo = createSupabaseRepositoryFactory({ url: URL_BASE, publishableKey: KEY, fetch }).forUser({
      userId: USER_ID,
      accessToken: TOKEN,
    });

    const habits = await repo.listHabits('active');

    expect(habits).toHaveLength(1);
    expect(habits[0].created_at).toBe('2026-12-01T10:00:00.000Z');
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call.url.pathname).toBe('/rest/v1/habits');
    expect(call.headers.get('apikey')).toBe(KEY);
    expect(call.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(call.url.searchParams.get('user_id')).toBe(`eq.${USER_ID}`);
    expect(call.url.searchParams.get('archived_at')).toBe('is.null');
    expect(call.url.searchParams.get('order')).toBe('created_at.desc');
  });

  it('filters archived habits and scopes getHabit/delete by id AND user_id', async () => {
    const { fetch, calls } = createFakeFetch((req) =>
      req.method === 'DELETE' ? { json: [] } : { json: [] },
    );
    const repo = createSupabaseRepositoryFactory({ url: URL_BASE, publishableKey: KEY, fetch }).forUser({
      userId: USER_ID,
      accessToken: TOKEN,
    });

    await repo.listHabits('archived');
    expect(calls[0].url.searchParams.get('archived_at')).toBe('not.is.null');

    expect(await repo.deleteHabit(HABIT.id)).toBe(false);
    const del = calls[1];
    expect(del.method).toBe('DELETE');
    expect(del.url.searchParams.get('id')).toBe(`eq.${HABIT.id}`);
    expect(del.url.searchParams.get('user_id')).toBe(`eq.${USER_ID}`);
  });

  it('treats invalid UUID (22P02) as not found and hides DB errors behind AppError 500', async () => {
    let mode: 'uuid' | 'boom' = 'uuid';
    const { fetch } = createFakeFetch(() =>
      mode === 'uuid'
        ? { status: 400, json: { code: '22P02', message: 'invalid input syntax for type uuid' } }
        : { status: 500, json: { code: 'XX000', message: 'secret internal detail' } },
    );
    const repo = createSupabaseRepositoryFactory({ url: URL_BASE, publishableKey: KEY, fetch }).forUser({
      userId: USER_ID,
      accessToken: TOKEN,
    });

    expect(await repo.getHabit('not-a-uuid')).toBeNull();

    mode = 'boom';
    const err = await repo.listHabits('all').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).statusCode).toBe(500);
    expect((err as AppError).code).toBe('DATABASE_ERROR');
    expect((err as AppError).message).not.toContain('secret');
  });

  it('addLog ignores unique violation races and posts user_id with the log', async () => {
    const { fetch, calls } = createFakeFetch(() => ({
      status: 409,
      json: { code: '23505', message: 'duplicate key' },
    }));
    const repo = createSupabaseRepositoryFactory({ url: URL_BASE, publishableKey: KEY, fetch }).forUser({
      userId: USER_ID,
      accessToken: TOKEN,
    });

    await expect(repo.addLog(HABIT.id, '2026-12-08')).resolves.toBeUndefined();
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      habit_id: HABIT.id,
      user_id: USER_ID,
      completed_date: '2026-12-08',
    });
  });

  it('paginates habit_logs beyond the 1000-row PostgREST page', async () => {
    const page = Array.from({ length: 1000 }, (_, i) => ({
      habit_id: HABIT.id,
      completed_date: '2026-01-01',
      created_at: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`,
    }));
    const { fetch, calls } = createFakeFetch((req) => ({
      json: req.url.searchParams.get('offset') === '0' ? page : [page[0]],
    }));
    const repo = createSupabaseRepositoryFactory({ url: URL_BASE, publishableKey: KEY, fetch }).forUser({
      userId: USER_ID,
      accessToken: TOKEN,
    });

    const logs = await repo.listLogs();
    expect(logs).toHaveLength(1001);
    expect(calls).toHaveLength(2);
  });

  it('calls supabase.rpc("get_habit_streak") with p_habit_id, p_today and user Bearer token', async () => {
    const { fetch, calls } = createFakeFetch(() => ({ json: 5 }));
    const repo = createSupabaseRepositoryFactory({ url: URL_BASE, publishableKey: KEY, fetch }).forUser({
      userId: USER_ID,
      accessToken: TOKEN,
    });

    const streak = await repo.getHabitStreak(HABIT.id, '2026-12-18');

    expect(streak).toBe(5);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url.pathname).toBe('/rest/v1/rpc/get_habit_streak');
    expect(calls[0].headers.get('apikey')).toBe(KEY);
    expect(calls[0].headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      p_habit_id: HABIT.id,
      p_today: '2026-12-18',
    });
  });
});

describe('createSupabaseTokenVerifier', () => {
  it('returns null for malformed tokens without throwing', async () => {
    const { fetch } = createFakeFetch(() => ({ status: 401, json: { message: 'invalid' } }));
    const verify = createSupabaseTokenVerifier({ url: URL_BASE, publishableKey: KEY, fetch });

    expect(await verify('not-a-jwt')).toBeNull();
    expect(await verify('a.b.c')).toBeNull();
  });
});
