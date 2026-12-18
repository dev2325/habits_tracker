import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import type { RepositoryFactory } from './db/repository.js';
import { createSupabaseRepositoryFactory } from './db/supabaseRepository.js';
import {
  createAuthMiddleware,
  createSupabaseTokenVerifier,
  type TokenVerifier,
} from './middleware/auth.js';
import { createAchievementsRouter } from './routes/achievements.js';
import { createAuthRouter } from './routes/auth.js';
import { createExportRouter } from './routes/export.js';
import { createHabitsRouter } from './routes/habits.js';
import { createStatsRouter } from './routes/stats.js';
import { getTodayUTC } from './services/streakService.js';
import { AppError } from './types/index.js';

export interface AppDependencies {
  /** Проверка access_token Supabase Auth (getClaims). */
  verifyToken: TokenVerifier;
  /** Фабрика репозиториев, привязанных к пользователю (RLS через его токен). */
  repositories: RepositoryFactory;
}

export interface AppOptions {
  getToday?: () => string;
  clientDistPath?: string;
}

export function createApp(deps: AppDependencies, options: AppOptions = {}): Express {
  const getToday = options.getToday ?? getTodayUTC;

  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
    }),
  );
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  const requireAuth = createAuthMiddleware(deps.verifyToken, deps.repositories);

  app.use('/api/auth', createAuthRouter(requireAuth));
  app.use('/api/habits', requireAuth, createHabitsRouter(getToday));
  app.use('/api/stats', requireAuth, createStatsRouter(getToday));
  app.use('/api/achievements', requireAuth, createAchievementsRouter(getToday));
  app.use('/api/export', requireAuth, createExportRouter(getToday));

  app.use('/api', (_req, _res, next) => {
    next(new AppError(404, 'Эндпоинт не найден', 'NOT_FOUND'));
  });

  if (options.clientDistPath && fs.existsSync(options.clientDistPath)) {
    app.use(express.static(options.clientDistPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(options.clientDistPath!, 'index.html'));
    });
  }

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      const details = err.errors.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      res.status(400).json({
        error: details[0]?.message ?? 'Ошибка валидации данных',
        code: 'VALIDATION_ERROR',
        details,
      });
      return;
    }

    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Внутренняя ошибка сервера';
    res.status(500).json({
      error: message,
      code: 'INTERNAL_SERVER_ERROR',
    });
  });

  return app;
}

let cachedVercelApp: Express | null = null;

function getVercelApp(): Express {
  if (cachedVercelApp) return cachedVercelApp;

  const url = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    const fallback = express();
    fallback.use((_req, res) => {
      res.status(500).json({
        error: 'На сервере не заданы SUPABASE_URL и SUPABASE_PUBLISHABLE_KEY.',
        code: 'MISSING_ENV',
      });
    });
    cachedVercelApp = fallback;
    return cachedVercelApp;
  }

  cachedVercelApp = createApp({
    verifyToken: createSupabaseTokenVerifier({ url, publishableKey }),
    repositories: createSupabaseRepositoryFactory({ url, publishableKey }),
  });
  return cachedVercelApp;
}

export default function handler(req: Request, res: Response): void {
  getVercelApp()(req, res);
}
