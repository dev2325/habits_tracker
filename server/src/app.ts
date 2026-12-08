import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { createAuthMiddleware } from './middleware/auth.js';
import { createAchievementsRouter } from './routes/achievements.js';
import { createAuthRouter } from './routes/auth.js';
import { createExportRouter } from './routes/export.js';
import { createHabitsRouter } from './routes/habits.js';
import { createStatsRouter } from './routes/stats.js';
import { getTodayUTC } from './services/streakService.js';
import { AppError } from './types/index.js';

export interface AppOptions {
  jwtSecret?: string;
  getToday?: () => string;
  clientDistPath?: string;
}

export function createApp(db: DatabaseSync, options: AppOptions = {}): Express {
  const jwtSecret = options.jwtSecret ?? process.env.JWT_SECRET ?? 'dev-habits-tracker-secret-key';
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

  const requireAuth = createAuthMiddleware(jwtSecret);

  app.use('/api/auth', createAuthRouter(db, jwtSecret));
  app.use('/api/habits', requireAuth, createHabitsRouter(db, getToday));
  app.use('/api/stats', requireAuth, createStatsRouter(db, getToday));
  app.use('/api/achievements', requireAuth, createAchievementsRouter(db, getToday));
  app.use('/api/export', requireAuth, createExportRouter(db, getToday));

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
