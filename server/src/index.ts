import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createDatabase } from './db/database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 4000);
const DB_PATH = process.env.DB_PATH ?? path.resolve(__dirname, '../data/habits.db');
const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-habits-tracker-secret-key';
const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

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
  if (await isHabitsTrackerRunning(PORT)) {
    console.log(
      `Habits Tracker API is already running at http://localhost:${PORT} — reusing existing server.`,
    );
    return;
  }

  const db = createDatabase(DB_PATH);
  const app = createApp(db, {
    jwtSecret: JWT_SECRET,
    clientDistPath: CLIENT_DIST,
  });

  const shutdown = () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };

  const server = app.listen(PORT, (err?: NodeJS.ErrnoException) => {
    if (err) {
      process.off('SIGINT', shutdown);
      process.off('SIGTERM', shutdown);
      db.close();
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

void main();
