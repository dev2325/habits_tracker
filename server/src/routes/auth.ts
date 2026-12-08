import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { createAuthMiddleware, signToken } from '../middleware/auth.js';
import type { PublicUser, UserRow } from '../types/index.js';
import { AppError } from '../types/index.js';

const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Имя должно содержать минимум 2 символа')
    .max(60, 'Имя не должно превышать 60 символов'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Введите корректный email')
    .max(120, 'Email слишком длинный'),
  password: z
    .string()
    .min(6, 'Пароль должен содержать минимум 6 символов')
    .max(100, 'Пароль слишком длинный'),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Введите корректный email'),
  password: z.string().min(1, 'Введите пароль'),
});

function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    createdAt: row.created_at,
  };
}

export function createAuthRouter(db: DatabaseSync, jwtSecret: string): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(jwtSecret);

  router.post('/register', async (req, res, next) => {
    try {
      const parsed = registerSchema.parse(req.body);

      const existing = db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(parsed.email) as { id: string } | undefined;

      if (existing) {
        throw new AppError(409, 'Пользователь с таким email уже зарегистрирован', 'EMAIL_EXISTS');
      }

      const id = crypto.randomUUID();
      const passwordHash = await bcrypt.hash(parsed.password, 10);
      const createdAt = new Date().toISOString();

      db.prepare(
        `INSERT INTO users (id, email, name, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(id, parsed.email, parsed.name, passwordHash, createdAt);

      const user: PublicUser = {
        id,
        email: parsed.email,
        name: parsed.name,
        createdAt,
      };

      const token = signToken({ id: user.id, email: user.email, name: user.name }, jwtSecret);
      res.status(201).json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);

      const row = db
        .prepare('SELECT id, email, name, password_hash, created_at FROM users WHERE email = ?')
        .get(parsed.email) as UserRow | undefined;

      if (!row) {
        throw new AppError(401, 'Неверный email или пароль', 'INVALID_CREDENTIALS');
      }

      const validPassword = await bcrypt.compare(parsed.password, row.password_hash);
      if (!validPassword) {
        throw new AppError(401, 'Неверный email или пароль', 'INVALID_CREDENTIALS');
      }

      const user = toPublicUser(row);
      const token = signToken({ id: user.id, email: user.email, name: user.name }, jwtSecret);
      res.json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, (req, res, next) => {
    try {
      const userId = req.user!.id;
      const row = db
        .prepare('SELECT id, email, name, password_hash, created_at FROM users WHERE id = ?')
        .get(userId) as UserRow | undefined;

      if (!row) {
        throw new AppError(401, 'Пользователь не найден', 'USER_NOT_FOUND');
      }

      res.json({ user: toPublicUser(row) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
