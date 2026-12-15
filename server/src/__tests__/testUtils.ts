import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { createApp } from '../app.js';
import { createDatabase } from '../db/database.js';
import { createSqliteRepositoryFactory } from '../db/sqliteRepository.js';
import type { TokenVerifier } from '../middleware/auth.js';

export interface TestUser {
  userId: string;
  token: string;
}

export interface TestContext {
  db: DatabaseSync;
  app: ReturnType<typeof createApp>;
  addUser: (name: string, email: string) => TestUser;
}

/**
 * Фейковый верификатор: токен вида `test-token:<userId>` валиден, если пользователь
 * существует. Так тесты доменной логики не зависят от сети и Supabase Auth.
 */
export function createTestContext(getToday: () => string): TestContext {
  const db = createDatabase(':memory:');

  const verifyToken: TokenVerifier = async (token) => {
    const match = /^test-token:(.+)$/.exec(token);
    if (!match) return null;
    const row = db
      .prepare('SELECT id, email, name FROM users WHERE id = ?')
      .get(match[1]) as { id: string; email: string; name: string } | undefined;
    return row ? { sub: row.id, email: row.email, name: row.name } : null;
  };

  const app = createApp(
    { verifyToken, repositories: createSqliteRepositoryFactory(db) },
    { getToday },
  );

  const addUser = (name: string, email: string): TestUser => {
    const userId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, created_at)
       VALUES (?, ?, ?, 'supabase-auth', ?)`,
    ).run(userId, email.toLowerCase(), name, new Date().toISOString());
    return { userId, token: `test-token:${userId}` };
  };

  return { db, app, addUser };
}
