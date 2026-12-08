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

const db = createDatabase(DB_PATH);
const app = createApp(db, {
  jwtSecret: JWT_SECRET,
  clientDistPath: CLIENT_DIST,
});

const server = app.listen(PORT, () => {
  console.log(`Habits Tracker API listening on http://localhost:${PORT}`);
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
