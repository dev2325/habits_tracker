-- Private schema for internal trigger functions (not exposed via PostgREST Data API)
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to postgres, service_role, supabase_auth_admin;

-- 1. User profiles synced from auth.users
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  created_at timestamptz not null default now()
);

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  derived_name text;
begin
  derived_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Пользователь'
  );
  if char_length(derived_name) < 2 then
    derived_name := derived_name || '_user';
  end if;
  derived_name := left(derived_name, 60);

  insert into public.profiles (id, email, name, created_at)
  values (
    new.id,
    coalesce(new.email, ''),
    derived_name,
    coalesce(new.created_at, now())
  )
  on conflict (id) do update
    set email = excluded.email,
        name = excluded.name;

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;
grant execute on function private.handle_new_user() to postgres, service_role, supabase_auth_admin;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function private.handle_new_user();

-- 2. Habits table
create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  category text not null default 'other'
    check (category in ('health', 'sport', 'learning', 'work', 'mindfulness', 'other')),
  color text not null default '#10b981'
    check (color ~ '^#[0-9a-fA-F]{6}$'),
  icon text not null default 'sparkles'
    check (char_length(btrim(icon)) between 1 and 32),
  target_days_per_week smallint not null default 7
    check (target_days_per_week between 1 and 7),
  archived_at timestamptz default null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint habits_id_user_id_unique unique (id, user_id)
);

-- 3. Habit completion logs table (composite FK guarantees log belongs to same user as habit)
create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  habit_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  completed_date date not null,
  created_at timestamptz not null default now(),
  constraint habit_logs_habit_date_unique unique (habit_id, completed_date),
  constraint habit_logs_habit_owner_fk
    foreign key (habit_id, user_id)
    references public.habits(id, user_id)
    on delete cascade
);

-- 4. Unlocked achievements table
create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  achievement_code text not null check (char_length(btrim(achievement_code)) between 1 and 64),
  unlocked_at timestamptz not null default now(),
  constraint achievements_user_code_unique unique (user_id, achievement_code)
);

-- 5. Indexes covering all foreign keys, RLS predicates, and main query patterns
create index if not exists habits_user_created_idx
  on public.habits (user_id, created_at desc);

create index if not exists habit_logs_user_date_idx
  on public.habit_logs (user_id, completed_date);

create index if not exists habit_logs_habit_user_idx
  on public.habit_logs (habit_id, user_id);

-- 6. Role privileges (principle of least privilege)
grant usage on schema public to authenticated;
revoke all on public.profiles, public.habits, public.habit_logs, public.achievements from anon;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.habits to authenticated;
grant select, insert, update, delete on public.habit_logs to authenticated;
grant select, insert, delete on public.achievements to authenticated;

-- 7. Enable Row Level Security on all public tables
alter table public.profiles enable row level security;
alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;
alter table public.achievements enable row level security;

-- Profiles RLS policies
create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

create policy profiles_insert_own
  on public.profiles
  for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Habits RLS policies
create policy habits_select_own
  on public.habits
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy habits_insert_own
  on public.habits
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy habits_update_own
  on public.habits
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy habits_delete_own
  on public.habits
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Habit logs RLS policies (also block writes to archived or foreign habits)
create policy habit_logs_select_own
  on public.habit_logs
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy habit_logs_insert_own
  on public.habit_logs
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.habits h
      where h.id = habit_id
        and h.user_id = (select auth.uid())
        and h.archived_at is null
    )
  );

create policy habit_logs_update_own
  on public.habit_logs
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.habits h
      where h.id = habit_id
        and h.user_id = (select auth.uid())
        and h.archived_at is null
    )
  );

create policy habit_logs_delete_own
  on public.habit_logs
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Achievements RLS policies
create policy achievements_select_own
  on public.achievements
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy achievements_insert_own
  on public.achievements
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy achievements_delete_own
  on public.achievements
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
