# План миграции Habits Tracker на Supabase Auth и PostgreSQL (RLS)

Ветка разработки: `feat/supabase-migration` (рабочая SQLite-версия сохранена в `main` и `dev`).

## Статус этапов
- [x] **Шаг 1**: Подготовка проекта `habits-tracker` (`sjrkopmzzrapkdbgohlb`), применение схемы PostgreSQL 17, триггера профилей, индексов, RLS-политик и проверка `get_advisors` (`supabase/migrations/20261215153443_init_habits_tracker_schema_and_rls.sql`, `supabase/migrations/20261215153901_harden_rls_auto_enable_permissions.sql`).
- [x] **Шаг 2**: Идемпотентный скрипт переноса (`scripts/migrate-sqlite-to-supabase.ts`), перенос 4 пользователей (с сохранением UUID и `bcrypt`-хешей без сброса паролей), 11 привычек (вкл. 2 архивные), 34 отметок и 11 достижений, сверка целостности и живая проверка входа + RLS.
- [x] **Шаг 3**: Перевод бэкенда (`server/`) на Supabase Postgres и JWT-верификацию Supabase Auth (`server/src/db/repository.ts`, `supabaseRepository.ts`, `sqliteRepository.ts`, `middleware/auth.ts`; `POST /api/auth/register|login` удалены — вход/регистрация на клиенте через Supabase Auth, бэкенд оставил `GET /api/auth/me`).
- [x] **Шаг 4**: Перевод фронтенда (`client/`) на Supabase Auth SDK (`@supabase/supabase-js`).
- [x] **Шаг 5**: Тестирование (`typecheck`, `test`, `build`), живая API E2E-проверка с реальным проектом Supabase и обновление документации.

---

## 1. Аудит исходного состояния (SQLite + Express Auth + Supabase MCP)

### 1.1. Локальная база `server/data/habits.db` (`server/src/db/database.ts`)
Использовались 4 таблицы на встроенном `node:sqlite` (`TEXT`-колонки для UUID, ISO-дат и `YYYY-MM-DD`):

| Таблица | Ключевые поля и ограничения | Перенесённые данные из `habits.db` |
|---|---|---|
| `users` | `id` (UUIDv4), `email UNIQUE`, `name`, `password_hash` (`$2b$10$...`), `created_at` | **4 пользователя** (`ivan@example.com`, `qa@example.com`, `alex@example.com`, `browser_check_1249@example.com`) |
| `habits` | `id` (UUIDv4), `user_id FK -> users(id) ON DELETE CASCADE`, `title`, `description`, `category`, `color`, `icon`, `target_days_per_week` (`1..7`), `archived_at`, `created_at`, `updated_at` | **11 привычек** (из них 2 в архиве) |
| `habit_logs` | `id` (UUIDv4), `habit_id FK -> habits(id) ON DELETE CASCADE`, `user_id FK -> users(id) ON DELETE CASCADE`, `completed_date` (`YYYY-MM-DD`), `created_at`, `UNIQUE(habit_id, completed_date)` | **34 отметки** выполнения |
| `achievements` | `id` (UUIDv4), `user_id FK -> users(id) ON DELETE CASCADE`, `achievement_code`, `unlocked_at`, `UNIQUE(user_id, achievement_code)` | **11 открытых достижений** |

> Все `id` в локальной SQLite уже являлись валидными `UUIDv4`, а `password_hash` — хешами `bcryptjs` (`$2b$10$...`). Все 4 аккаунта перенесены в `auth.users` + `auth.identities` + `public.profiles` без сброса паролей и с сохранением связей `user_id`.

### 1.2. Исходная авторизация и доменная логика
- **Backend Auth** (`server/src/routes/auth.ts`, `server/src/middleware/auth.ts`): эндпоинты `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` подписывали симметричный `HS256` JWT (`JWT_SECRET`, срок 7 дней).
- **Frontend Auth** (`client/src/api/client.ts`, `client/src/context/AuthContext.tsx`): хранит токен в `localStorage['habits_tracker_token']` и подставляет `Authorization: Bearer <token>`.
- **Доменный слой** (`server/src/services/streakService.ts`, `server/src/services/achievementService.ts`, `server/src/routes/habits.ts`, `server/src/routes/stats.ts`, `server/src/routes/export.ts`): расчёт серий в `Date.UTC`, недели с понедельника (Пн–Вс), запрет будущих дат (`400 FUTURE_DATE`) и отметок архивных привычек (`400 HABIT_ARCHIVED`), ленивая фиксация 8 достижений и CSV-экспорт.

### 1.3. Целевой проект в Supabase
- **Организация**: `MyOrg` (`id: grqqclvxyqoerfsxxkom`)
- **Целевой проект**: **`habits-tracker`** (`ref: sjrkopmzzrapkdbgohlb`, регион `eu-west-1`, PostgreSQL `17.12.0.002`)
- **API URL**: `https://sjrkopmzzrapkdbgohlb.supabase.co`
- **Статус**: `ACTIVE_HEALTHY` (схема, RLS и данные развёрнуты и проверены).

---

## 2. Зафиксированная целевая архитектура (Вариант 2А — Full-Stack + RLS)

Утверждена связка **React + Supabase Auth SDK + Express API + Supabase PostgreSQL с принудительным RLS**:
1. **Frontend (`client/`)** использует `@supabase/supabase-js` (`VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY`) для входа, регистрации, выхода и автообновления сессии (`access_token`).
2. **Backend (`server/`)** верифицирует пользовательский токен через `supabase.auth.getClaims(token)` и обращается к БД через **request-scoped клиент с Publishable Key и пользовательским `Bearer`-токеном** (без `service_role` в рантайме API), благодаря чему все запросы выполняются от роли `authenticated` под контролем RLS (`(select auth.uid()) = user_id`).
3. Вся доменная логика (`streakService`, `achievementService`, CSV-экспорт, валидация Zod и контракты `/api/*`) полностью сохраняется.

```mermaid
flowchart LR
  UI["React Client (@supabase/supabase-js)"] -- "1. signUp / signIn / auto-refresh" --> SAuth["Supabase Auth (auth.users)"]
  UI -- "2. Bearer access_token (?today=YYYY-MM-DD)" --> API["Express 5 API (getClaims + Zod + Domain Logic)"]
  API -- "3. Request-scoped Supabase Client (Publishable Key + User JWT)" --> PG["Supabase Postgres 17 (RLS: auth.uid() = user_id)"]
```

---

## 3. Проектирование схемы PostgreSQL и политик RLS

### 3.1. Схема БД (`public`) по best practices Postgres 17
Используются строгие нативные типы PostgreSQL (`uuid`, `timestamptz`, `date`, `smallint`) и составной внешний ключ для защиты от перекрёстных ссылок между пользователями:

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : "id -> id (CASCADE)"
  AUTH_USERS ||--o{ HABITS : "id -> user_id (CASCADE)"
  AUTH_USERS ||--o{ HABIT_LOGS : "id -> user_id (CASCADE)"
  AUTH_USERS ||--o{ ACHIEVEMENTS : "id -> user_id (CASCADE)"
  HABITS ||--o{ HABIT_LOGS : "(id, user_id) -> (habit_id, user_id) (CASCADE)"
```

1. **`public.profiles`** (профиль пользователя + триггер синхронизации с `auth.users`):
   - `id uuid primary key references auth.users(id) on delete cascade`
   - `email text not null`
   - `name text not null check (char_length(btrim(name)) between 2 and 60)`
   - `created_at timestamptz not null default now()`
   - Триггер `on_auth_user_created` (`after insert on auth.users` → `private.handle_new_user()`) автоматически создаёт запись в `public.profiles` (беря имя из `raw_user_meta_data->>'name'`), чтобы не использовать редактируемый пользователем `user_metadata` в логике авторизации.
2. **`public.habits`**:
   - `id uuid primary key default gen_random_uuid()`
   - `user_id uuid not null references auth.users(id) on delete cascade`
   - `title text not null check (char_length(btrim(title)) between 1 and 80)`
   - `description text not null default '' check (char_length(description) <= 300)`
   - `category text not null default 'other' check (category in ('health', 'sport', 'learning', 'work', 'mindfulness', 'other'))`
   - `color text not null default '#10b981' check (color ~ '^#[0-9a-fA-F]{6}$')`
   - `icon text not null default 'sparkles' check (char_length(btrim(icon)) between 1 and 32)`
   - `target_days_per_week smallint not null default 7 check (target_days_per_week between 1 and 7)`
   - `archived_at timestamptz default null`
   - `created_at timestamptz not null default now()`
   - `updated_at timestamptz not null default now()`
   - `unique (id, user_id)` — обеспечивает составной FK из `habit_logs`
3. **`public.habit_logs`**:
   - `id uuid primary key default gen_random_uuid()`
   - `habit_id uuid not null`
   - `user_id uuid not null references auth.users(id) on delete cascade`
   - `completed_date date not null` (форматируется в `YYYY-MM-DD`, отсекает невалидные даты на уровне СУБД)
   - `created_at timestamptz not null default now()`
   - `unique (habit_id, completed_date)`
   - `foreign key (habit_id, user_id) references public.habits(id, user_id) on delete cascade` — гарантирует на уровне БД, что отметку нельзя привязать к чужой привычке
4. **`public.achievements`**:
   - `id uuid primary key default gen_random_uuid()`
   - `user_id uuid not null references auth.users(id) on delete cascade`
   - `achievement_code text not null check (char_length(btrim(achievement_code)) between 1 and 64)`
   - `unlocked_at timestamptz not null default now()`
   - `unique (user_id, achievement_code)`
5. **Индексы под RLS и внешние ключи**:
   - `habits_user_created_idx on public.habits (user_id, created_at desc)`
   - `habit_logs_user_date_idx on public.habit_logs (user_id, completed_date)`
   - `habit_logs_habit_user_idx on public.habit_logs (habit_id, user_id)`
   - Уникальные ограничения `unique (habit_id, completed_date)` и `unique (user_id, achievement_code)` автоматически покрывают индексы по `(habit_id, completed_date)` и `(user_id)`.

### 3.2. Политики Row Level Security (RLS) и привилегии ролей
- Включён `ENABLE ROW LEVEL SECURITY` на всех 4 таблицах `public.profiles`, `public.habits`, `public.habit_logs`, `public.achievements`.
- Отозван доступ у роли `anon` (`REVOKE ALL ON ... FROM anon`) и выданы минимально необходимые привилегии роли `authenticated`.
- Во всех политиках используется `TO authenticated` (без устаревшего `auth.role()`) и обёртка `(select auth.uid())` для кеширования `InitPlan` планировщиком Postgres:
  - **`profiles`**: `SELECT`, `INSERT` и `UPDATE` (`USING ((select auth.uid()) = id)` + `WITH CHECK ((select auth.uid()) = id)`).
  - **`habits`**: раздельные политики `SELECT`, `INSERT` (`WITH CHECK`), `UPDATE` (`USING` + `WITH CHECK`, запрещающий подмену `user_id`) и `DELETE` (`USING`) по предикату `(select auth.uid()) = user_id`.
  - **`habit_logs`**:
    - `SELECT` и `DELETE`: `USING ((select auth.uid()) = user_id)`.
    - `INSERT` и `UPDATE`: `WITH CHECK ((select auth.uid()) = user_id AND EXISTS (SELECT 1 FROM public.habits h WHERE h.id = habit_id AND h.user_id = (select auth.uid()) AND h.archived_at IS NULL))` — запрещает отмечать чужие или заархивированные привычки даже при прямом запросе к БД.
  - **`achievements`**: `SELECT`, `INSERT` (`WITH CHECK`), `DELETE` по `(select auth.uid()) = user_id`.

---

## 4. Пошаговый план реализации

### Шаг 1. Подготовка проекта `habits-tracker` (`sjrkopmzzrapkdbgohlb`) и применение схемы + RLS — ВЫПОЛНЕНО
1. Подключиться к активному проекту `habits-tracker` (`sjrkopmzzrapkdbgohlb`, `ACTIVE_HEALTHY`, Postgres `17.12`).
2. Проверить текущие таблицы и расширения (`list_tables`, `list_extensions`), получить URL проекта и publishable key (`get_project_url`, `get_publishable_keys`).
3. Применить DDL-схему (`profiles`, `habits`, `habit_logs`, `achievements`), триггер создания профиля, индексы, `GRANT`/`REVOKE` и RLS-политики, сохранить версионируемые файлы миграций в `supabase/migrations/`.
4. Запустить `get_advisors` (`security`, `performance`, `health`) через Supabase MCP и убедиться в отсутствии предупреждений по схеме и RLS.

### Шаг 2. Перенос существующих пользователей и данных из `server/data/habits.db` — ВЫПОЛНЕНО
1. Подготовить идемпотентный скрипт миграции `scripts/migrate-sqlite-to-supabase.ts` (читает `server/data/habits.db` строго в режиме `readOnly`, исходный файл БД остаётся нетронутым).
2. Импортировать все 4 аккаунта в `auth.users`, `auth.identities` и `public.profiles` с сохранением их исходных `UUID`, `email`, `created_at` и существующих `bcrypt`-хешей `password_hash` (`$2b$10$...`, `email_confirmed_at` заполнен).
3. Перенести доменные таблицы (`11` привычек, вкл. `2` архивные; `34` отметки `habit_logs`; `11` достижений `achievements`).
4. Сверить точное совпадение количества записей по каждому из 4 пользователей и выполнить живую проверку входа (`POST /auth/v1/token?grant_type=password`) и изоляции RLS (`anon` = `401`, `authenticated` видит только свои записи, запись логов в архивные и чужие привычки возвращает `403`).

### Шаг 3. Перевод бэкенда (`server/`) на Supabase Postgres и JWT-верификацию Supabase Auth — ВЫПОЛНЕНО
1. Установить `@supabase/supabase-js` в `server/` (с фиксацией точной версии в `package.json` и `package-lock.json`).
2. Вынести слой доступа к данным в асинхронный интерфейс репозитория (`server/src/db/repository.ts`):
   - `SupabaseRepository` — работает поверх request-scoped Supabase-клиента (`SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` + заголовок `Authorization: Bearer <token>` пользователя), никогда не обходя RLS.
   - `SqliteRepository` — адаптер поверх `:memory:` `node:sqlite`, позволяющий сохранить быстрые автономные интеграционные тесты доменной логики без зависимости от сети, плюс отдельные тесты адаптера Supabase.
3. Обновить `server/src/middleware/auth.ts`:
   - Проверять токен Supabase Auth через `supabase.auth.getClaims(token)` (быстрая проверка по JWKS с фолбэком на `getUser(token)`), маппить `sub` → `req.user.id`, `email`, имя из `profiles`/`user_metadata`.
4. Обновить роуты `habits.ts`, `stats.ts`, `achievements.ts`, `export.ts` и `auth.ts` (`GET /api/auth/me`) на `async/await` работу через репозиторий, сохранив 100% форматов ответов и кодов ошибок (`VALIDATION_ERROR`, `FUTURE_DATE`, `HABIT_ARCHIVED`, `HABIT_NOT_FOUND`).
5. Добавить `.env.example` для `server/` и `client/` (убедиться, что `.env` остаётся в `.gitignore` и секретные ключи никогда не попадают в клиентский код или Git).

### Шаг 4. Перевод фронтенда (`client/`) на Supabase Auth SDK — ВЫПОЛНЕНО
1. Установить `@supabase/supabase-js` в `client/` и создать `client/src/api/supabase.ts` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`).
2. Обновить `client/src/context/AuthContext.tsx` и `client/src/components/AuthForm.tsx`:
   - Заменить кастомные вызовы `/api/auth/login` и `/api/auth/register` на `supabase.auth.signInWithPassword`, `supabase.auth.signUp({ email, password, options: { data: { name } } })` и `supabase.auth.signOut()`.
   - Использовать `supabase.auth.getSession()` + подписку `supabase.auth.onAuthStateChange(...)` для автоматического обновления `access_token` и сохранения дедупликации старта в `React.StrictMode`.
   - Усилить клиентскую проверку формата email (`^[^\s@]+@[^\s@]+\.[^\s@]+$`) и корректно обрабатывать режим подтверждения почты, если он включён в настройках Supabase Auth.
3. Обновить `client/src/api/client.ts`: брать актуальный `session.access_token` из Supabase-сессии для запросов к `/api/habits`, `/api/stats/overview`, `/api/achievements`, `/api/export`.

### Шаг 5. Тестирование, документация и финальная верификация (DoD) — ВЫПОЛНЕНО
1. Обновить и дополнить тесты в `server/src/__tests__/` и `client/src/__tests__/` (авторизация через Supabase Auth моки/клиент, проверка изоляции пользователей, граничных дат, архивации и дедупликации в `StrictMode`).
2. Проверить успешное прохождение всех команд:
   - `npm run typecheck`
   - `npm test`
   - `npm run build`
3. Провести живую end-to-end проверку с реальным проектом Supabase: вход существующим пользователем из старой SQLite-базы со старым паролем, проверка перенесённых привычек/архива/логов, создание новой привычки и отметки.
4. Актуализировать `README.md` и `docs/implementation_plan.md` для ветки `feat/supabase-migration`.
