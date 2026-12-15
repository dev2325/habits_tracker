# План реализации веб-приложения для трекинга привычек (Habits Tracker)

> [!NOTE]
> **Актуализация (миграция на Supabase).** Ниже описана исходная архитектура. Сейчас хранилище — Supabase Postgres с RLS, авторизация — Supabase Auth (клиент через `@supabase/supabase-js`), сервер проверяет Supabase JWT и работает с БД от имени пользователя; `POST /api/auth/register|login`, `bcryptjs`, `jsonwebtoken` и `JWT_SECRET` удалены, `node:sqlite` остался только для тестов. Токен хранится SDK Supabase, клиентский `api/client.ts` держит access token в памяти. Подробности и чек-лист: [supabase_migration_plan.md](./supabase_migration_plan.md).

## Цель проекта

Создать полнофункциональное веб-приложение для трекинга привычек на стеке **React + TypeScript + Node.js (Express) + SQLite**, с регистрацией и входом пользователей (JWT), полным CRUD привычек, ежедневными отметками, календарными тепловыми картами активности (12-недельной и 30-дневной в стиле GitHub), подсчётом серий (стриков), системой геймификации (достижения с сохранением в SQLite), выгрузкой истории в CSV, дашбордом аналитики и полным покрытием тестами на бэкенде и фронтенде.

## На что обратить внимание перед стартом

> [!IMPORTANT]
> **Встроенный `node:sqlite` вместо нативных драйверов**
> В окружении установлен Node.js `v24.16.0`, в котором проверена работа встроенного модуля `node:sqlite` (`DatabaseSync`). Его использование избавляет от необходимости устанавливать Visual Studio C++ Build Tools / `node-gyp` на Windows, сохраняя полноценную локальную SQLite-базу в файле `server/data/habits.db` (и мгновенную `:memory:` БД для тестов).

> [!NOTE]
> **Хранение JWT-секрета и безопасность**
> Пароли хешируются через `bcryptjs` (10 раундов), токены подписываются через `jsonwebtoken` с секретом из переменной окружения `JWT_SECRET` (с дефолтным значением для локальной разработки и файлом `.env.example`). Все данные (`habits`, `habit_logs`, `achievements`) строго изолированы по `user_id` авторизованного пользователя.

## Архитектура системы

```mermaid
flowchart LR
    UI["React SPA (Vite + TypeScript)"]
    API["Express REST API (TypeScript)"]
    Auth["JWT Middleware + bcryptjs"]
    Svc["Streak, Stats & Achievement Services"]
    DB[("SQLite (node:sqlite)\nserver/data/habits.db")]

    UI -- "HTTP JSON / CSV + Bearer JWT\n(Vite proxy /api)" --> API
    API --> Auth
    Auth --> Svc
    Svc --> DB
```

### Схема базы данных SQLite

```mermaid
erDiagram
    USERS ||--o{ HABITS : owns
    USERS ||--o{ HABIT_LOGS : records
    USERS ||--o{ ACHIEVEMENTS : unlocks
    HABITS ||--o{ HABIT_LOGS : tracks

    USERS {
        text id PK
        text email UK
        text name
        text password_hash
        text created_at
    }

    HABITS {
        text id PK
        text user_id FK
        text title
        text description
        text category
        text color
        text icon
        integer target_days_per_week
        text archived_at
        text created_at
        text updated_at
    }

    HABIT_LOGS {
        text id PK
        text habit_id FK
        text user_id FK
        text completed_date
        text created_at
    }

    ACHIEVEMENTS {
        text id PK
        text user_id FK
        text achievement_code
        text unlocked_at
    }
```

> В таблице `habit_logs` задаётся ограничение `UNIQUE(habit_id, completed_date)` и `ON DELETE CASCADE`, что гарантирует отсутствие дублей отметок за один день и автоматическую очистку истории при удалении привычки. В таблице `achievements` ограничение `UNIQUE(user_id, achievement_code)` и `ON DELETE CASCADE` гарантируют однократную фиксацию даты открытия награды (`unlocked_at`) для каждого пользователя.

---

## Структура проекта

Проект организован как **npm workspaces монорепозиторий** (`server` и `client`) с общими командами запуска и тестирования из корня и справочником API в [API_DOCS.md](../API_DOCS.md).

### 1. Корневая конфигурация проекта

#### [package.json](../package.json)
- Конфигурация `workspaces: ["server", "client"]`.
- Скрипты:
  - `dev` — одновременный запуск бэкенда и фронтенда (`concurrently`).
  - `build` — сборка TypeScript-сервера и production-бандла клиента.
  - `test` — запуск всех тестов (сервер + клиент).
  - `test:server`, `test:client` — запуск тестов по отдельности.
  - `typecheck` — проверка типов `tsc --noEmit` в обоих пакетах.

#### [.gitignore](../.gitignore)
- Исключение `node_modules/`, `dist/`, `server/data/*.db*`, `.env`, `coverage/`.

#### [.env.example](../.env.example)
- Шаблон переменных окружения (`PORT=4000`, `JWT_SECRET=...`, `DB_PATH=./data/habits.db`).

---

### 2. Backend (`server/`)

Стек: **Express 5**, **TypeScript**, **`node:sqlite`**, **Zod** (валидация входных данных), **`bcryptjs`**, **`jsonwebtoken`**, **`cors`**, **`helmet`**.

#### `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`
- Конфигурация TypeScript (ESM/NodeNext), скрипты `dev` (`tsx watch`), `build`, `test`.

#### `server/src/db/database.ts`
- Фабрика `createDatabase(dbPath: string)` на базе `DatabaseSync` из `node:sqlite`.
- Автоматическое включение `PRAGMA foreign_keys = ON` и `PRAGMA journal_mode = WAL` (для файловой БД).
- Инициализация таблиц `users`, `habits` (включая `archived_at` для архивации без потери истории и идемпотентную миграцию `ALTER TABLE` для существующих файлов БД), `habit_logs`, `achievements` и индексов (`idx_habits_user_id`, `idx_habit_logs_habit_date`, `idx_habit_logs_user_date`, `idx_achievements_user_id`) при старте.

#### `server/src/services/streakService.ts`
Чистые функции расчёта метрик (работают с датами формата `YYYY-MM-DD` через `Date.UTC` без ошибок часовых поясов и перехода на летнее время):
- `calculateCurrentStreak(dates: string[], today: string): number` — текущая непрерывная серия дней (учитывает `today` или `yesterday`, чтобы активный стрик не сбрасывался до вечерней отметки).
- `calculateBestStreak(dates: string[]): number` — максимальная серия за всё время.
- `calculateWeeklyProgress(dates: string[], today: string, targetDaysPerWeek: number)` — выполнено за текущую календарную неделю (Пн–Вс) относительно цели.
- `buildHeatmap(habitsCount: number, logsByDate: Map<string, number>, today: string, days = 84)` — N-дневная матрица интенсивности (`level: 0 | 1 | 2 | 3 | 4`), используемая как для 84-дневной карты статистики, так и для 30-дневной карты на вкладке достижений.
- `buildWeekdayStats(...)` и `buildCategoryStats(...)` — статистика по дням недели и категориям.

#### `server/src/services/achievementService.ts`
Сервис системы геймификации и синхронизации достижений с таблицей `achievements`:
- Каталог из 8 достижений в фиксированном порядке: `first_habit` («Первая привычка»), `first_checkin` («Первый шаг»), `habit_collector` («Коллекционер привычек», 5 привычек), `streak_3` («Разгон: 3 дня подряд»), `streak_7` («Серия 7 дней»), `streak_30` («Железная дисциплина», 30 дней), `perfect_week` («Идеальная неделя», 100% недельной цели Пн–Вс по всем привычкам), `completions_50` («Мастер регулярности», 50 отметок).
- При достижении `progress >= target` запись автоматически сохраняется в таблицу `achievements` с фиксацией `unlocked_at` (повторные запросы сохраняют статус `unlocked: true` и исходную метку `unlockedAt`).
- Формирует сводку `summary` (`unlockedCount`, `totalCount`, `completionPercentage`) и 30-дневную тепловую карту `monthlyHeatmap`.

#### `server/src/middleware/auth.ts`
- Проверка заголовка `Authorization: Bearer <token>`, верификация JWT, извлечение `req.user = { id, email, name }`. Возврат `401` при отсутствии или невалидности токена.

#### `server/src/routes/auth.ts`
- `POST /api/auth/register` — валидация через Zod, проверка уникальности email (`409 Conflict`), хеширование пароля, создание пользователя, возврат `{ token, user }`.
- `POST /api/auth/login` — проверка пароля, возврат `{ token, user }` (или `401`).
- `GET /api/auth/me` — профиль текущего пользователя.

#### `server/src/routes/habits.ts`
- `GET /api/habits` — список привычек пользователя со стриками, недельным прогрессом и отметками за последние 7/84 дней, с поддержкой фильтра `?status=active|archived|all` (по умолчанию `active`).
- `POST /api/habits` — создание привычки (`title`, `description`, `category`, `color`, `icon`, `targetDaysPerWeek` 1..7).
- `PATCH /api/habits/:id` — редактирование привычки (только владельцем).
- `PATCH /api/habits/:id/archive` и `PATCH /api/habits/:id/restore` — перенос привычки в архив и восстановление без удаления истории отметок.
- `DELETE /api/habits/:id` — удаление привычки и каскадное удаление её отметок.
- `POST /api/habits/:id/toggle` — переключение отметки за дату `YYYY-MM-DD` (по умолчанию сегодня; запрет отметок на будущие даты `400 FUTURE_DATE` и на архивные привычки `400 HABIT_ARCHIVED`).

#### `server/src/routes/stats.ts`
- `GET /api/stats/overview` — сводная статистика:
  - KPI: всего привычек, выполнено сегодня, % выполнения сегодня, % выполнения за неделю, лучший стрик, всего отметок;
  - `heatmap` за последние 12 недель (84 дня);
  - `weekdayBreakdown` (Пн–Вс);
  - `categoryBreakdown` (по категориям);
  - `habitRankings` (стабильность за 30 дней и стрики по каждой привычке).

#### `server/src/routes/achievements.ts`
- `GET /api/achievements?today=YYYY-MM-DD` — расчёт и синхронизация 8 достижений текущего пользователя, сводка прогресса геймификации и 30-дневная тепловая карта `monthlyHeatmap` (при невалидной дате — `400 INVALID_DATE`).

#### `server/src/routes/export.ts`
- `GET /api/export?today=YYYY-MM-DD` — выгрузка истории выполнения привычек текущего пользователя (`completed_date <= today`) в формате CSV (`text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="habits-export-YYYY-MM-DD.csv"`) с колонками `completed_date,habit_id,habit_title,category,target_days_per_week,logged_at` и экранированием спецсимволов по RFC 4180.

#### `server/src/app.ts` & `server/src/index.ts`
- `createApp(db, options)` — отделённая от `app.listen()` сборка Express-приложения (маршруты `/api/health`, `/api/auth`, `/api/habits`, `/api/stats`, `/api/achievements`, `/api/export`) для удобного тестирования через Supertest с изолированной `:memory:` БД.
- Глобальный обработчик ошибок (Zod validation -> `400 VALIDATION_ERROR`, `AppError` -> соответствующий статус и код, остальные -> `500 INTERNAL_SERVER_ERROR`).

---

### 3. Frontend (`client/`)

Стек: **React 19**, **TypeScript**, **Vite**, **`lucide-react`** (иконки), модульный CSS с дизайн-токенами (чистый, современный интерфейс в спокойной палитре с чёткой визуальной иерархией, адаптивной вёрсткой и плавными микро-анимациями).

#### `client/package.json`, `client/vite.config.ts`, `client/tsconfig.json`, `client/index.html`
- Настройка Vite proxy `/api -> http://localhost:4000` для бесшовной разработки.
- Настройка Vitest с `jsdom` и `@testing-library/jest-dom`.

#### `client/src/types/index.ts`
- Общие TypeScript-типы (`User`, `Habit`, `HabitInput`, `StatsOverview`, `HeatmapDay`, `AchievementItem`, `AchievementsResponse`, категории, пресеты цветов и иконок).

#### `client/src/api/client.ts`
- Типизированный HTTP-клиент (`fetch`) с автоматической подстановкой Bearer JWT из `localStorage`, обработкой ошибок, автоматическим выходом при `401`, а также методами `getAchievements(today)` и `exportHabitsCsv(today)` для скачивания CSV-отчёта.

#### `client/src/context/AuthContext.tsx`
- Управление сессией пользователя (`user`, `token`, `loading`, `login`, `register`, `logout`), проверка токена при старте через `/api/auth/me`.

#### `client/src/components/AuthForm.tsx`
- Экран входа и регистрации с переключением вкладок, клиентской валидацией и понятным отображением ошибок сервера.

#### `client/src/components/HabitCard.tsx` & `client/src/components/HabitModal.tsx`
- **Карточка привычки**: цветной акцент, иконка, категория, статус «В архиве», кнопка быстрого чек-ина на сегодня, интерактивная **7-дневная полоса** (можно отметить/снять любой из последних 7 дней; заблокирована для архивных привычек), индикатор прогресса цели на неделю (`3 / 5 дн.`), бейджи текущего и лучшего стрика, кнопки редактирования, архивации/восстановления и удаления.
- **Модальное окно создания/редактирования**: название, описание, выбор категории (Здоровье, Спорт, Обучение, Работа, Осознанность, Другое), выбор цвета, выбор иконки, селектор цели дней в неделю (1–7).

#### `client/src/components/ActivityHeatmap.tsx`
- Календарная сетка активности в стиле GitHub Contributions (выравнивание по неделям Пн–Вс): 5 уровней насыщенности цвета, подписи месяцев и дней недели, интерактивный тултип с датой и количеством выполненных привычек. Поддерживает как 12-недельный (84 дня), так и 30-дневный режим отображения.

#### `client/src/components/AchievementsAnalytics.tsx`
- Верхняя сводная панель прогресса геймификации (`unlockedCount / totalCount`, общий прогресс-бар) и кнопка **«Скачать CSV-отчёт»** с формированием UTF-8 CSV-файла в браузере и выводом ошибок (`role="alert"`).
- Месячная (30-дневная) тепловая карта активности в стиле GitHub (`monthlyHeatmap`).
- Секция карточек достижений с доступным переключателем фильтра (`role="group"`: «Все», «Полученные», «Заблокированные»), визуальным различением открытых (акцентный бейдж «Получено», дата открытия) и закрытых наград (иконка замка, прогресс-бар `role="progressbar"` с подписью `progress / target`).

#### `client/src/components/StatsDashboard.tsx`
- Верхняя панель KPI-карточек (Сегодня, За неделю, Лучший стрик, Всего отметок).
- Компонент `ActivityHeatmap` (12 недель).
- График активности по дням недели (SVG bar chart, без тяжёлых внешних библиотек).
- Разбивка прогресса по категориям и рейтинг стабильности привычек за 30 дней.

#### `client/src/App.tsx` & `client/src/styles/index.css`
- Три основные вкладки в шапке: **Привычки** (трекер + быстрые отметки + недельный вид), **Достижения и Аналитика** (награды + 30-дневная тепловая карта + экспорт в CSV) и **Статистика** (12-недельный heatmap + графики + аналитика), плюс кнопка «+ Новая привычка» и меню пользователя с выходом.
- Мгновенное обновление UI после чек-инов и фоновый пересчёт статистики и достижений.

---

### 4. Покрытие тестами

#### Backend-тесты (`server/src/__tests__/`)
- **`streakService.test.ts`** — unit-тесты расчёта текущего и лучшего стриков (пустые даты, разрывы, сохранение стрика со вчерашнего дня, переход через границу месяца/года, дубли), недельного прогресса и генерации heatmap.
- **`auth.test.ts`** — integration-тесты (Vitest + Supertest + `:memory:` SQLite): регистрация, дубликат email (`409`), валидация слабых/некорректных данных (`400`), вход с правильным и неверным паролем (`401`), доступ к `/api/auth/me` с токеном и без токена.
- **`habits.test.ts`** — integration-тесты: полный CRUD, переключение отметок (`toggle` вкл/выкл), запрет отметок на будущие даты, пересчёт стриков и `/api/stats/overview`, проверка **изоляции данных между пользователями**.
- **`achievements_export.test.ts`** — integration-тесты эндпоинтов `GET /api/achievements` и `GET /api/export`: проверка `401` без JWT, `400 INVALID_DATE`, начального состояния наград и пустого CSV, разблокировки достижений и сохранения `unlockedAt` в таблице `achievements`, 30-дневного `monthlyHeatmap`, экранирования запятых/кавычек в CSV по RFC 4180 и строгой изоляции между пользователями.

#### Frontend-тесты (`client/src/__tests__/`)
- **`AuthForm.test.tsx`** — переключение вход/регистрация, отправка формы, отображение ошибок валидации и ошибок API.
- **`HabitModal.test.tsx`** — создание и редактирование привычки, валидация пустого названия, выбор цели дней в неделю и категории.
- **`HabitCard.test.tsx`** — отображение стриков и недельного прогресса, клик по чек-ину на сегодня и по прошлым дням недели, вызов редактирования/удаления.
- **`StatsDashboard.test.tsx`** — рендеринг KPI-карточек, 84 ячеек `ActivityHeatmap`, графика по дням недели и разбивки по категориям.
- **`AchievementsAnalytics.test.tsx`** — рендеринг полученных и заблокированных карточек достижений с прогресс-барами, фильтрация («Все» / «Полученные» / «Заблокированные»), отображение 30 ячеек месячной тепловой карты и скачивание CSV-отчёта.
- **`App.test.tsx`** — сквозной компонентный тест авторизованного сценария: загрузка привычек, создание новой привычки, отметка выполнения и переключение между вкладками «Привычки», «Достижения и Аналитика» и «Статистика» с мокированным API.

---

## План верификации

### Автоматическая проверка
```powershell
npm run typecheck
npm test
npm run build
```
Ожидается 0 ошибок TypeScript, 100% прохождение всех unit-, integration- и component-тестов, а также успешная production-сборка клиента и сервера.

### Ручная / браузерная проверка
1. Запуск приложения (`npm run dev` или `npm start`).
2. Проверка полного пользовательского сценария в браузере:
   - Регистрация нового аккаунта и перезагрузка страницы (проверка сохранения сессии).
   - Создание 2–3 привычек с разными категориями, цветами и целями.
   - Отметка выполнения за сегодня и несколько прошлых дней недели, проверка обновления стриков.
   - Переход на вкладку «Достижения и Аналитика»: проверка открытых наград, прогресс-баров, фильтрации, 30-дневной тепловой карты и скачивания CSV-отчёта.
   - Переход на вкладку «Статистика»: проверка отображения 12-недельного heatmap, графика по дням недели и KPI.
   - Редактирование и удаление привычки, выход и повторный вход.
