import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import { createApp } from './app.js';
import { createSupabaseRepositoryFactory } from './db/supabaseRepository.js';
import { createSupabaseTokenVerifier } from './middleware/auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Локальные .env (не коммитятся): server/.env, затем корневой .env. Уже заданные переменные не перезаписываются.
for (const envPath of [path.resolve(__dirname, '../.env'), path.resolve(__dirname, '../../.env')]) {
  try {
    process.loadEnvFile(envPath);
  } catch {
    // файл отсутствует — используем переменные окружения процесса
  }
}

const PORT = Number(process.env.PORT ?? 4000);
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

function buildApp(): Express {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    const fallbackApp = express();
    fallbackApp.use((_req, res) => {
      res.status(500).json({
        error: 'На сервере не заданы SUPABASE_URL и SUPABASE_PUBLISHABLE_KEY.',
        code: 'MISSING_ENV',
      });
    });
    return fallbackApp;
  }

  return createApp(
    {
      verifyToken: createSupabaseTokenVerifier({
        url: SUPABASE_URL,
        publishableKey: SUPABASE_PUBLISHABLE_KEY,
      }),
      repositories: createSupabaseRepositoryFactory({
        url: SUPABASE_URL,
        publishableKey: SUPABASE_PUBLISHABLE_KEY,
      }),
    },
    { clientDistPath: process.env.VERCEL ? undefined : CLIENT_DIST },
  );
}

const app = buildApp();

async function isHabitsTrackerRunning(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://localhost:${port}/api/health`, {
      signal: AbortSignal.timeout(800),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { status?: string };
    return data?.status === 'ok';
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    console.error(
      'Не заданы SUPABASE_URL и SUPABASE_PUBLISHABLE_KEY. Скопируйте server/.env.example в server/.env.',
    );
    process.exitCode = 1;
    return;
  }

  if (await isHabitsTrackerRunning(PORT)) {
    console.log(
      `Habits Tracker API is already running at http://localhost:${PORT} — reusing existing server.`,
    );
    return;
  }

  const shutdown = () => {
    server.close(() => process.exit(0));
  };

  const server = app.listen(PORT, (err?: NodeJS.ErrnoException) => {
    if (err) {
      process.off('SIGINT', shutdown);
      process.off('SIGTERM', shutdown);
      if (err.code === 'EADDRINUSE') {
        console.error(`Port ${PORT} is already in use by another process.`);
      } else {
        console.error(`Failed to start Habits Tracker API on port ${PORT}:`, err.message);
      }
      process.exitCode = 1;
      return;
    }
    console.log(`Habits Tracker API listening on http://localhost:${PORT}`);
  });

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (!process.env.VERCEL) {
  void main();
}

export default app;
