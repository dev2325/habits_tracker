/**
 * Idempotent migration script from local SQLite (server/data/habits.db)
 * to Supabase Auth (auth.users + auth.identities + public.profiles)
 * and PostgreSQL tables (public.habits, public.habit_logs, public.achievements).
 *
 * Modes:
 *   1. Emit transactional SQL (for Supabase SQL Editor / MCP execute_sql / psql):
 *      node --experimental-strip-types scripts/migrate-sqlite-to-supabase.ts --emit-sql > seed.sql
 *
 *   2. Direct REST / Admin API import (using SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY):
 *      $env:SUPABASE_URL="https://<ref>.supabase.co"
 *      $env:SUPABASE_SERVICE_ROLE_KEY="<secret_or_service_role_key>"
 *      node --experimental-strip-types scripts/migrate-sqlite-to-supabase.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

interface SqliteUser {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  created_at: string;
}

interface SqliteHabit {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category: string;
  color: string;
  icon: string;
  target_days_per_week: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface SqliteHabitLog {
  id: string;
  habit_id: string;
  user_id: string;
  completed_date: string;
  created_at: string;
}

interface SqliteAchievement {
  id: string;
  user_id: string;
  achievement_code: string;
  unlocked_at: string;
}

interface SqliteSnapshot {
  users: SqliteUser[];
  habits: SqliteHabit[];
  habitLogs: SqliteHabitLog[];
  achievements: SqliteAchievement[];
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DB_PATH = path.resolve(__dirname, '../server/data/habits.db');

function readSqliteSnapshot(dbPath: string): SqliteSnapshot {
  const db = new DatabaseSync(dbPath, { open: true, readOnly: true });
  try {
    const users = db
      .prepare('SELECT id, email, name, password_hash, created_at FROM users ORDER BY created_at ASC')
      .all() as unknown as SqliteUser[];

    const habits = db
      .prepare(
        `SELECT id, user_id, title, description, category, color, icon,
                target_days_per_week, archived_at, created_at, updated_at
         FROM habits
         ORDER BY created_at ASC`,
      )
      .all() as unknown as SqliteHabit[];

    const habitLogs = db
      .prepare(
        `SELECT id, habit_id, user_id, completed_date, created_at
         FROM habit_logs
         ORDER BY created_at ASC`,
      )
      .all() as unknown as SqliteHabitLog[];

    const achievements = db
      .prepare(
        `SELECT id, user_id, achievement_code, unlocked_at
         FROM achievements
         ORDER BY unlocked_at ASC`,
      )
      .all() as unknown as SqliteAchievement[];

    return { users, habits, habitLogs, achievements };
  } finally {
    db.close();
  }
}

function buildDollarQuotedJson(value: unknown, tagBase = 'payload'): string {
  const json = JSON.stringify(value);
  let tag = tagBase;
  let idx = 0;
  while (json.includes(`$${tag}$`)) {
    idx += 1;
    tag = `${tagBase}_${idx}`;
  }
  return `$${tag}$${json}$${tag}$::jsonb`;
}

export function buildTransactionalMigrationSql(snapshot: SqliteSnapshot): string {
  const usersJson = buildDollarQuotedJson(snapshot.users, 'users_json');
  const habitsJson = buildDollarQuotedJson(snapshot.habits, 'habits_json');
  const logsJson = buildDollarQuotedJson(snapshot.habitLogs, 'logs_json');
  const achievementsJson = buildDollarQuotedJson(snapshot.achievements, 'ach_json');

  return `begin;

-- 1. Upsert users into auth.users (fires on_auth_user_created trigger -> public.profiles)
insert into auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  confirmation_token,
  recovery_token,
  email_change_token_new,
  email_change,
  email_change_token_current,
  email_change_confirm_status,
  phone_change,
  phone_change_token,
  reauthentication_token,
  raw_app_meta_data,
  raw_user_meta_data,
  is_super_admin,
  is_sso_user,
  is_anonymous,
  created_at,
  updated_at
)
select
  '00000000-0000-0000-0000-000000000000'::uuid,
  u.id,
  'authenticated',
  'authenticated',
  lower(btrim(u.email)),
  u.password_hash,
  u.created_at,
  '',
  '',
  '',
  '',
  '',
  0,
  '',
  '',
  '',
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object(
    'sub', u.id::text,
    'email', lower(btrim(u.email)),
    'name', btrim(u.name),
    'email_verified', true,
    'phone_verified', false
  ),
  false,
  false,
  false,
  u.created_at,
  u.created_at
from jsonb_to_recordset(${usersJson}) as u(
  id uuid,
  email text,
  name text,
  password_hash text,
  created_at timestamptz
)
on conflict (id) do update
  set email = excluded.email,
      encrypted_password = excluded.encrypted_password,
      email_confirmed_at = coalesce(auth.users.email_confirmed_at, excluded.email_confirmed_at),
      raw_user_meta_data = auth.users.raw_user_meta_data || excluded.raw_user_meta_data,
      updated_at = now();

-- Ensure public.profiles stays in sync even on conflict update
insert into public.profiles (id, email, name, created_at)
select
  u.id,
  lower(btrim(u.email)),
  btrim(u.name),
  u.created_at
from jsonb_to_recordset(${usersJson}) as u(
  id uuid,
  email text,
  name text,
  password_hash text,
  created_at timestamptz
)
on conflict (id) do update
  set email = excluded.email,
      name = excluded.name;

-- 2. Upsert email identities into auth.identities
insert into auth.identities (
  provider_id,
  user_id,
  identity_data,
  provider,
  last_sign_in_at,
  created_at,
  updated_at
)
select
  u.id::text,
  u.id,
  jsonb_build_object(
    'sub', u.id::text,
    'email', lower(btrim(u.email)),
    'email_verified', true,
    'phone_verified', false
  ),
  'email',
  u.created_at,
  u.created_at,
  u.created_at
from jsonb_to_recordset(${usersJson}) as u(
  id uuid,
  email text,
  name text,
  password_hash text,
  created_at timestamptz
)
on conflict (provider_id, provider) do update
  set identity_data = excluded.identity_data,
      updated_at = now();

-- 3. Upsert public.habits (preserving archived_at)
insert into public.habits (
  id,
  user_id,
  title,
  description,
  category,
  color,
  icon,
  target_days_per_week,
  archived_at,
  created_at,
  updated_at
)
select
  h.id,
  h.user_id,
  h.title,
  coalesce(h.description, ''),
  h.category,
  h.color,
  h.icon,
  h.target_days_per_week,
  h.archived_at,
  h.created_at,
  h.updated_at
from jsonb_to_recordset(${habitsJson}) as h(
  id uuid,
  user_id uuid,
  title text,
  description text,
  category text,
  color text,
  icon text,
  target_days_per_week smallint,
  archived_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
on conflict (id) do update
  set title = excluded.title,
      description = excluded.description,
      category = excluded.category,
      color = excluded.color,
      icon = excluded.icon,
      target_days_per_week = excluded.target_days_per_week,
      archived_at = excluded.archived_at,
      updated_at = excluded.updated_at;

-- 4. Upsert public.habit_logs
insert into public.habit_logs (
  id,
  habit_id,
  user_id,
  completed_date,
  created_at
)
select
  hl.id,
  hl.habit_id,
  hl.user_id,
  hl.completed_date,
  hl.created_at
from jsonb_to_recordset(${logsJson}) as hl(
  id uuid,
  habit_id uuid,
  user_id uuid,
  completed_date date,
  created_at timestamptz
)
on conflict (habit_id, completed_date) do nothing;

-- 5. Upsert public.achievements
insert into public.achievements (
  id,
  user_id,
  achievement_code,
  unlocked_at
)
select
  a.id,
  a.user_id,
  a.achievement_code,
  a.unlocked_at
from jsonb_to_recordset(${achievementsJson}) as a(
  id uuid,
  user_id uuid,
  achievement_code text,
  unlocked_at timestamptz
)
on conflict (user_id, achievement_code) do nothing;

commit;
`;
}

async function migrateViaRestApi(
  supabaseUrl: string,
  serviceRoleKey: string,
  snapshot: SqliteSnapshot,
): Promise<void> {
  const baseUrl = supabaseUrl.replace(/\/+$/, '');
  const adminHeaders = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
  };

  for (const user of snapshot.users) {
    const res = await fetch(`${baseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        id: user.id,
        email: user.email.trim().toLowerCase(),
        password_hash: user.password_hash,
        email_confirm: true,
        user_metadata: { name: user.name.trim() },
      }),
    });

    if (!res.ok && res.status !== 422) {
      const text = await res.text();
      throw new Error(`Failed to import user ${user.email} (${res.status}): ${text}`);
    }
  }

  const upsertTable = async (table: string, onConflict: string, rows: unknown[]) => {
    if (rows.length === 0) return;
    const res = await fetch(
      `${baseUrl}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`,
      {
        method: 'POST',
        headers: {
          ...adminHeaders,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(rows),
      },
    );
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Failed to upsert ${table} (${res.status}): ${text}`);
    }
  };

  await upsertTable('habits', 'id', snapshot.habits);
  await upsertTable('habit_logs', 'habit_id,completed_date', snapshot.habitLogs);
  await upsertTable('achievements', 'user_id,achievement_code', snapshot.achievements);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const emitSql = args.includes('--emit-sql');
  const outArg = args.find((arg) => arg.startsWith('--out='))?.slice('--out='.length);
  const dbPathArg = args.find((arg) => arg.startsWith('--db='))?.slice('--db='.length);
  const dbPath = dbPathArg ? path.resolve(dbPathArg) : DEFAULT_DB_PATH;

  const snapshot = readSqliteSnapshot(dbPath);

  if (emitSql) {
    const sql = buildTransactionalMigrationSql(snapshot);
    if (outArg) {
      fs.writeFileSync(path.resolve(outArg), sql, 'utf8');
    } else {
      process.stdout.write(sql);
    }
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for REST Admin API import, or pass --emit-sql.',
    );
    process.exitCode = 1;
    return;
  }

  await migrateViaRestApi(supabaseUrl, serviceRoleKey, snapshot);
  console.log(
    `Migrated ${snapshot.users.length} users, ${snapshot.habits.length} habits, ${snapshot.habitLogs.length} habit_logs, ${snapshot.achievements.length} achievements.`,
  );
}

void main();
