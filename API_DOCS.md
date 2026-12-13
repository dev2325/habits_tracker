# Документация API и базы данных — Habits Tracker

Полный технический справочник по REST API, схеме базы данных SQLite (`node:sqlite`), системе геймификации и запуску монорепозитория **Habits Tracker**.

---

## Содержание

1. [Обзор API](#1-обзор-api)
   - [Базовый URL и форматы данных](#базовый-url-и-форматы-данных)
   - [Авторизация (JWT)](#авторизация-jwt)
   - [Часовые пояса, даты и календарная неделя](#часовые-пояса-даты-и-календарная-неделя)
   - [Единый формат и коды ошибок](#единый-формат-и-коды-ошибок)
2. [Схема базы данных SQLite (`node:sqlite`)](#2-схема-базы-данных-sqlite-nodesqlite)
   - [ER-диаграмма](#er-диаграмма)
   - [Описание таблиц и ограничений](#описание-таблиц-и-ограничений)
   - [Индексы](#индексы)
3. [Справочник REST-эндпоинтов](#3-справочник-rest-эндпоинтов)
   - [3.1. `GET /api/health` — Проверка состояния сервера](#31-get-apihealth--проверка-состояния-сервера)
   - [3.2. `POST /api/auth/register` — Регистрация пользователя](#32-post-apiauthregister--регистрация-пользователя)
   - [3.3. `POST /api/auth/login` — Вход и получение JWT](#33-post-apiauthlogin--вход-и-получение-jwt)
   - [3.4. `GET /api/auth/me` — Профиль текущего пользователя](#34-get-apiauthme--профиль-текущего-пользователя)
   - [3.5. `GET /api/habits` — Список привычек со статистикой](#35-get-apihabits--список-привычек-со-статистикой)
   - [3.6. `POST /api/habits` — Создание привычки](#36-post-apihabits--создание-привычки)
   - [3.7. `PATCH /api/habits/:id` — Частичное обновление привычки](#37-patch-apihabitsid--частичное-обновление-привычки)
   - [3.8. `PATCH /api/habits/:id/archive` — Архивация привычки](#38-patch-apihabitsidarchive--архивация-привычки)
   - [3.9. `PATCH /api/habits/:id/restore` — Восстановление привычки из архива](#39-patch-apihabitsidrestore--восстановление-привычки-из-архива)
   - [3.10. `DELETE /api/habits/:id` — Удаление привычки](#310-delete-apihabitsid--удаление-привычки)
   - [3.11. `POST /api/habits/:id/toggle` — Переключение отметки выполнения](#311-post-apihabitsidtoggle--переключение-отметки-выполнения)
   - [3.12. `GET /api/stats/overview` — Сводная аналитика](#312-get-apistatsoverview--сводная-аналитика)
   - [3.13. `GET /api/achievements` — Достижения и 30-дневная тепловая карта](#313-get-apiachievements--достижения-и-30-дневная-тепловая-карта)
   - [3.14. `GET /api/export` — Экспорт истории привычек в CSV](#314-get-apiexport--экспорт-истории-привычек-в-csv)
4. [Установка, настройка `.env`, запуск и тестирование](#4-установка-настройка-env-запуск-и-тестирование)

---

## 1. Обзор API

### Базовый URL и форматы данных

- **Базовый URL сервера (API и production-сборка)**: `http://localhost:4000`
- **Dev-сервер клиента (Vite)**: `http://localhost:5173` (проксирует все запросы `/api/*` на `http://localhost:4000`)
- **Форматы контента**:
  - Все стандартные запросы и ответы используют `Content-Type: application/json; charset=utf-8` (максимальный размер JSON-тела запроса — `1mb`).
  - Эндпоинт выгрузки истории `GET /api/export` возвращает `Content-Type: text/csv; charset=utf-8` (формат RFC 4180).

### Авторизация (JWT)

Защищённые маршруты требуют передачи JWT-токена (срок действия — `7 дней`), полученного при регистрации (`POST /api/auth/register`) или входе (`POST /api/auth/login`), в HTTP-заголовке:

```http
Authorization: Bearer <JWT>
```

- **Публичные эндпоинты**: `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`.
- **Защищённые эндпоинты**: `GET /api/auth/me`, `/api/habits/*`, `/api/stats/*`, `GET /api/achievements`, `GET /api/export`.
- **Изоляция данных**: все SQL-запросы строго фильтруются по `user_id` из проверенного JWT. Обращение к чужой привычке возвращает `404 HABIT_NOT_FOUND` (без раскрытия факта существования ресурса). Поле `password_hash` никогда не сериализуется в ответах API.

### Часовые пояса, даты и календарная неделя

- **Формат дат**: все календарные даты в API и БД передаются и хранятся строго в формате `YYYY-MM-DD` (например, `2026-04-15`). Несуществующие календарные даты (такие как `2026-02-30`) отклоняются проверкой `isValidDateString` с кодом `400 INVALID_DATE`.
- **Защита от смещения часовых поясов (`?today=YYYY-MM-DD`)**:
  - На сервере арифметика дат выполняется исключительно в `Date.UTC`, что исключает ошибки перехода на летнее/зимнее время.
  - Клиент передаёт локальную сегодняшнюю дату пользователя query-параметром `?today=YYYY-MM-DD` во все эндпоинты расчёта стриков, статистики, наград и CSV-экспорта. Если параметр не передан, сервер использует текущую дату по UTC.
- **Правила доменной логики**:
  - Календарная неделя начинается с **понедельника (Пн–Вс)** во всех расчётах (`weeklyProgress`, тепловые карты активности, статистика по дням недели, награда `perfect_week`).
  - Отметки на будущие даты (`date > today`) запрещены и возвращают `400 FUTURE_DATE`.
  - Текущая серия (`currentStreak`) не сбрасывается до конца текущего дня, если привычка была выполнена вчера (отсчёт ведётся от `today`, либо от `yesterday`).

### Единый формат и коды ошибок

При любой ошибке клиентского запроса или сервера API возвращает структурированный JSON на русском языке:

```json
{
  "error": "Название привычки обязательно",
  "code": "VALIDATION_ERROR",
  "details": [
    {
      "path": "title",
      "message": "Название привычки обязательно"
    }
  ]
}
```

> Поле `details` присутствует при ошибках валидации схем **Zod** (`VALIDATION_ERROR`) и содержит массив конкретных полей и сообщений.

| Код ошибки (`code`) | HTTP-статус | Когда возникает |
| :--- | :---: | :--- |
| `VALIDATION_ERROR` | `400` | Ошибка валидации входных данных схемой Zod (пустое название, короткий пароль, неверный `#RRGGBB`, цель вне диапазона `1..7`, недопустимый фильтр `?status=...` и т.д.). |
| `INVALID_DATE` | `400` | Параметр `?today` или поле `date` не соответствует формату `YYYY-MM-DD` либо указывает на несуществующую календарную дату. |
| `FUTURE_DATE` | `400` | Попытка отметить выполнение привычки на дату в будущем (`date > today`). |
| `HABIT_ARCHIVED` | `400` | Попытка отметить или снять выполнение привычки, находящейся в архиве (`POST /api/habits/:id/toggle`). |
| `UNAUTHORIZED` | `401` | Отсутствует заголовок `Authorization: Bearer <JWT>` или токен пуст. |
| `INVALID_TOKEN` | `401` | Подпись JWT недействительна, формат повреждён или истёк срок действия токена. |
| `INVALID_CREDENTIALS` | `401` | Неверный email или пароль при входе (`POST /api/auth/login`). |
| `USER_NOT_FOUND` | `401` | Пользователь из валидного JWT более не существует в таблице `users` (`GET /api/auth/me`). |
| `HABIT_NOT_FOUND` | `404` | Привычка с указанным `id` не найдена или принадлежит другому пользователю. |
| `NOT_FOUND` | `404` | Запрошен несуществующий маршрут внутри префикса `/api/*`. |
| `EMAIL_EXISTS` | `409` | Попытка зарегистрировать аккаунт на уже занятый `email`. |
| `INTERNAL_SERVER_ERROR` | `500` | Непредвиденная внутренняя ошибка сервера. |

---

## 2. Схема базы данных SQLite (`node:sqlite`)

Проект использует встроенный в Node.js модуль `node:sqlite` (`DatabaseSync`) без внешних нативных аддонов. При инициализации соединения (`server/src/db/database.ts`) автоматически включаются:

- `PRAGMA foreign_keys = ON;` — строгий контроль внешних ключей и каскадного удаления (`ON DELETE CASCADE`);
- `PRAGMA journal_mode = WAL;` — журнал предзаписи для файловой базы (`server/data/habits.db`); в тестах используется изолированная БД `:memory:`.

### ER-диаграмма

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

### Описание таблиц и ограничений

#### 1. Таблица `users` — Пользователи

| Колонка | Тип SQLite | Ограничения | Описание |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID v4 пользователя (`crypto.randomUUID()`). |
| `email` | `TEXT` | `NOT NULL UNIQUE` | Email пользователя в нижнем регистре. |
| `name` | `TEXT` | `NOT NULL` | Отображаемое имя (2–60 символов). |
| `password_hash` | `TEXT` | `NOT NULL` | Хеш пароля `bcryptjs` (10 раундов соли). |
| `created_at` | `TEXT` | `NOT NULL` | Дата и время регистрации в формате ISO-8601 UTC. |

#### 2. Таблица `habits` — Привычки

| Колонка | Тип SQLite | Ограничения / Default | Описание |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID v4 привычки. |
| `user_id` | `TEXT` | `NOT NULL`, `FK -> users(id) ON DELETE CASCADE` | Владелец привычки. При удалении пользователя привычки удаляются каскадно. |
| `title` | `TEXT` | `NOT NULL` | Название привычки (1–80 символов). |
| `description` | `TEXT` | `NOT NULL DEFAULT ''` | Описание или заметка (до 300 символов). |
| `category` | `TEXT` | `NOT NULL DEFAULT 'other'` | Категория: `health`, `sport`, `learning`, `work`, `mindfulness`, `other`. |
| `color` | `TEXT` | `NOT NULL DEFAULT '#10b981'` | Акцентный HEX-цвет в формате `#RRGGBB`. |
| `icon` | `TEXT` | `NOT NULL DEFAULT 'sparkles'` | Идентификатор иконки (1–32 символа, например `sparkles`, `flame`, `book`). |
| `target_days_per_week` | `INTEGER` | `NOT NULL DEFAULT 7` | Целевое количество выполнений за календарную неделю (`1..7`). |
| `archived_at` | `TEXT` | `DEFAULT NULL` | Время переноса привычки в архив (ISO-8601 UTC) или `NULL` для активной привычки (для существующих файлов БД колонка добавляется автоматической идемпотентной миграцией `ALTER TABLE`). |
| `created_at` | `TEXT` | `NOT NULL` | Время создания в формате ISO-8601 UTC. |
| `updated_at` | `TEXT` | `NOT NULL` | Время последнего обновления в формате ISO-8601 UTC. |

#### 3. Таблица `habit_logs` — Журнал выполнения привычек

| Колонка | Тип SQLite | Ограничения | Описание |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID v4 записи о выполнении. |
| `habit_id` | `TEXT` | `NOT NULL`, `FK -> habits(id) ON DELETE CASCADE` | Ссылка на привычку (при удалении привычки все её отметки удаляются каскадно). |
| `user_id` | `TEXT` | `NOT NULL`, `FK -> users(id) ON DELETE CASCADE` | Ссылка на пользователя для быстрых выборок и строгой изоляции данных. |
| `completed_date` | `TEXT` | `NOT NULL` | Календарная дата выполнения в формате `YYYY-MM-DD`. |
| `created_at` | `TEXT` | `NOT NULL` | Точное время фиксации отметки (ISO-8601 UTC). |

- **Уникальное ограничение**: `UNIQUE(habit_id, completed_date)` — гарантирует не более одной отметки на привычку в конкретный календарный день.

#### 4. Таблица `achievements` — Разблокированные достижения

| Колонка | Тип SQLite | Ограничения | Описание |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID v4 записи о полученной награде. |
| `user_id` | `TEXT` | `NOT NULL`, `FK -> users(id) ON DELETE CASCADE` | Владелец награды (удаляется каскадно вместе с пользователем). |
| `achievement_code` | `TEXT` | `NOT NULL` | Код достижения из каталога (`first_habit`, `streak_7`, `perfect_week` и др.). |
| `unlocked_at` | `TEXT` | `NOT NULL` | Момент первого получения награды (ISO-8601 UTC), фиксируется навсегда. |

- **Уникальное ограничение**: `UNIQUE(user_id, achievement_code)` — исключает повторную выдачу одной и той же награды одному пользователю и сохраняет исходную дату получения `unlocked_at`.

### Индексы

| Имя индекса | Таблица и колонки | Назначение |
| :--- | :--- | :--- |
| `idx_habits_user_id` | `habits(user_id)` | Быстрая выборка списка привычек пользователя. |
| `idx_habit_logs_habit_date` | `habit_logs(habit_id, completed_date)` | Поиск и переключение отметки привычки за конкретную дату (`toggle`). |
| `idx_habit_logs_user_date` | `habit_logs(user_id, completed_date)` | Построение тепловых карт, расчёт статистики и выгрузка CSV по диапазону дат. |
| `idx_achievements_user_id` | `achievements(user_id)` | Быстрое чтение открытых достижений пользователя. |

---

## 3. Справочник REST-эндпоинтов

### 3.1. `GET /api/health` — Проверка состояния сервера

Публичный эндпоинт для проверки доступности API.

- **Авторизация**: не требуется.
- **Ответ `200 OK`**:

```json
{
  "status": "ok",
  "timestamp": "2026-04-15T10:30:00.000Z"
}
```

---

### 3.2. `POST /api/auth/register` — Регистрация пользователя

Создаёт новую учётную запись, хеширует пароль через `bcryptjs` (10 раундов) и сразу возвращает JWT-токен.

- **Авторизация**: не требуется.
- **Тело запроса (`application/json`)**:

| Поле | Тип | Обязательно | Правила валидации |
| :--- | :--- | :---: | :--- |
| `name` | `string` | Да | После `trim()`: от `2` до `60` символов. |
| `email` | `string` | Да | Корректный email, приводится к нижнему регистру, до `120` символов. |
| `password` | `string` | Да | От `6` до `100` символов. |

```json
{
  "name": "Алексей Смирнов",
  "email": "alexey@example.com",
  "password": "securePassword123"
}
```

- **Ответ `201 Created`**:

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "alexey@example.com",
    "name": "Алексей Смирнов",
    "createdAt": "2026-04-15T08:15:00.000Z"
  }
}
```

- **Возможные статусы**: `201 Created`, `400 VALIDATION_ERROR`, `409 EMAIL_EXISTS`.

---

### 3.3. `POST /api/auth/login` — Вход и получение JWT

Аутентифицирует пользователя по email и паролю и выдаёт JWT сроком на `7` дней.

- **Авторизация**: не требуется.
- **Тело запроса (`application/json`)**:

```json
{
  "email": "alexey@example.com",
  "password": "securePassword123"
}
```

- **Ответ `200 OK`**:

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "alexey@example.com",
    "name": "Алексей Смирнов",
    "createdAt": "2026-04-15T08:15:00.000Z"
  }
}
```

- **Возможные статусы**: `200 OK`, `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`.

---

### 3.4. `GET /api/auth/me` — Профиль текущего пользователя

Возвращает данные авторизованного пользователя по текущему токену (используется клиентом для восстановления сессии при загрузке).

- **Авторизация**: `Bearer <JWT>`.
- **Ответ `200 OK`**:

```json
{
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "alexey@example.com",
    "name": "Алексей Смирнов",
    "createdAt": "2026-04-15T08:15:00.000Z"
  }
}
```

- **Возможные статусы**: `200 OK`, `401 UNAUTHORIZED`, `401 INVALID_TOKEN`, `401 USER_NOT_FOUND`.

---

### 3.5. `GET /api/habits` — Список привычек со статистикой

Возвращает привычки текущего пользователя (отсортированные по `created_at DESC`) вместе с рассчитанными стриками, прогрессом текущей недели (Пн–Вс), признаком архивации и массивом выполненных дат за последние 84 дня.

- **Авторизация**: `Bearer <JWT>`.
- **Query-параметры**:
  - `today` *(опционально, `YYYY-MM-DD`)* — локальная сегодняшняя дата пользователя.
  - `status` *(опционально, `active` | `archived` | `all`, по умолчанию `active`)* — фильтр по статусу архивации:
    - `active` (значение по умолчанию, если параметр не передан или пуст) — только активные привычки (`archived_at IS NULL`);
    - `archived` — только архивные привычки (`archived_at IS NOT NULL`);
    - `all` — все привычки пользователя (активные и архивные);
    - любое иное значение возвращает `400 VALIDATION_ERROR`.
- **Пример запроса**: `GET /api/habits?today=2026-04-15&status=active`
- **Ответ `200 OK`**:

```json
{
  "habits": [
    {
      "id": "b1c2d3e4-1111-4222-8333-444455556666",
      "userId": "550e8400-e29b-41d4-a716-446655440000",
      "title": "Утренняя пробежка",
      "description": "30 минут в лёгком темпе",
      "category": "sport",
      "color": "#10b981",
      "icon": "dumbbell",
      "targetDaysPerWeek": 5,
      "isArchived": false,
      "archivedAt": null,
      "createdAt": "2026-04-01T07:00:00.000Z",
      "updatedAt": "2026-04-01T07:00:00.000Z",
      "currentStreak": 3,
      "bestStreak": 7,
      "completedToday": true,
      "weeklyProgress": {
        "completed": 3,
        "target": 5,
        "percentage": 60
      },
      "completedDates": [
        "2026-04-13",
        "2026-04-14",
        "2026-04-15"
      ],
      "totalCompletions": 12
    }
  ]
}
```

- **Возможные статусы**: `200 OK`, `400 VALIDATION_ERROR`, `400 INVALID_DATE`, `401 UNAUTHORIZED`.

---

### 3.6. `POST /api/habits` — Создание привычки

Создаёт новую привычку для авторизованного пользователя.

- **Авторизация**: `Bearer <JWT>`.
- **Query-параметры**:
  - `today` *(опционально, `YYYY-MM-DD`)* — опорная дата для расчёта начальной статистики.
- **Тело запроса (`application/json`)**:

| Поле | Тип | Обязательно | По умолчанию | Допустимые значения |
| :--- | :--- | :---: | :--- | :--- |
| `title` | `string` | Да | — | `1..80` символов после `trim()`. |
| `description` | `string` | Нет | `""` | До `300` символов после `trim()`. |
| `category` | `string` | Нет | `"other"` | `health` \| `sport` \| `learning` \| `work` \| `mindfulness` \| `other` |
| `color` | `string` | Нет | `"#10b981"` | HEX-цвет формата `#RRGGBB` (`/^#[0-9a-fA-F]{6}$/`). |
| `icon` | `string` | Нет | `"sparkles"` | Строка `1..32` символа (пресеты UI: `sparkles`, `flame`, `heart`, `dumbbell`, `book`, `brain`, `droplets`, `sun`, `code`, `target`, `leaf`, `music`). |
| `targetDaysPerWeek` | `integer` | Нет | `7` | Целое число от `1` до `7`. |

```json
{
  "title": "Чтение технической литературы",
  "description": "Минимум 20 страниц в день",
  "category": "learning",
  "color": "#3b82f6",
  "icon": "book",
  "targetDaysPerWeek": 5
}
```

- **Ответ `201 Created`**:

```json
{
  "habit": {
    "id": "c7d8e9f0-2222-4333-9444-555566667777",
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "title": "Чтение технической литературы",
    "description": "Минимум 20 страниц в день",
    "category": "learning",
    "color": "#3b82f6",
    "icon": "book",
    "targetDaysPerWeek": 5,
    "isArchived": false,
    "archivedAt": null,
    "createdAt": "2026-04-15T09:00:00.000Z",
    "updatedAt": "2026-04-15T09:00:00.000Z",
    "currentStreak": 0,
    "bestStreak": 0,
    "completedToday": false,
    "weeklyProgress": {
      "completed": 0,
      "target": 5,
      "percentage": 0
    },
    "completedDates": [],
    "totalCompletions": 0
  }
}
```

- **Возможные статусы**: `201 Created`, `400 VALIDATION_ERROR`, `400 INVALID_DATE`, `401 UNAUTHORIZED`.

---

### 3.7. `PATCH /api/habits/:id` — Частичное обновление привычки

Обновляет одно или несколько полей привычки текущего пользователя и пересчитывает `weeklyProgress` с учётом новой недельной цели.

- **Авторизация**: `Bearer <JWT>`.
- **Path-параметры**: `id` — UUID привычки.
- **Query-параметры**: `today` *(опционально, `YYYY-MM-DD`)*.
- **Тело запроса (`application/json`)** — все поля опциональны (`title`, `description`, `category`, `color`, `icon`, `targetDaysPerWeek`):

```json
{
  "title": "Чтение книг и статей",
  "targetDaysPerWeek": 6
}
```

- **Ответ `200 OK`**: возвращает `{ "habit": { ... } }` в том же формате, что и `POST /api/habits`.
- **Возможные статусы**: `200 OK`, `400 VALIDATION_ERROR`, `400 INVALID_DATE`, `401 UNAUTHORIZED`, `404 HABIT_NOT_FOUND`.

---

### 3.8. `PATCH /api/habits/:id/archive` — Архивация привычки

Переносит привычку текущего пользователя в архив без удаления истории её отметок, рекордов и открытых достижений. Если привычка уже находится в архиве, операция выполняется идемпотентно (сохраняется исходная метка `archivedAt` и возвращается `200 OK`).

- **Авторизация**: `Bearer <JWT>`.
- **Path-параметры**: `id` — UUID привычки.
- **Query-параметры**: `today` *(опционально, `YYYY-MM-DD`)* — опорная дата для расчёта статистики в ответе.
- **Ответ `200 OK`**:

```json
{
  "habit": {
    "id": "b1c2d3e4-1111-4222-8333-444455556666",
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "title": "Утренняя пробежка",
    "description": "30 минут в лёгком темпе",
    "category": "sport",
    "color": "#10b981",
    "icon": "dumbbell",
    "targetDaysPerWeek": 5,
    "isArchived": true,
    "archivedAt": "2026-04-15T18:00:00.000Z",
    "createdAt": "2026-04-01T07:00:00.000Z",
    "updatedAt": "2026-04-15T18:00:00.000Z",
    "currentStreak": 3,
    "bestStreak": 7,
    "completedToday": true,
    "weeklyProgress": {
      "completed": 3,
      "target": 5,
      "percentage": 60
    },
    "completedDates": [
      "2026-04-13",
      "2026-04-14",
      "2026-04-15"
    ],
    "totalCompletions": 12
  }
}
```

- **Возможные статусы**: `200 OK`, `400 INVALID_DATE`, `401 UNAUTHORIZED`, `404 HABIT_NOT_FOUND`.

---

### 3.9. `PATCH /api/habits/:id/restore` — Восстановление привычки из архива

Возвращает привычку текущего пользователя из архива в список активных (`archived_at = NULL`), сохраняя все ранее накопленные отметки выполнения и стрики.

- **Авторизация**: `Bearer <JWT>`.
- **Path-параметры**: `id` — UUID привычки.
- **Query-параметры**: `today` *(опционально, `YYYY-MM-DD`)*.
- **Ответ `200 OK`**: возвращает `{ "habit": { ... } }` с полями `"isArchived": false` и `"archivedAt": null`.
- **Возможные статусы**: `200 OK`, `400 INVALID_DATE`, `401 UNAUTHORIZED`, `404 HABIT_NOT_FOUND`.

---

### 3.10. `DELETE /api/habits/:id` — Удаление привычки

Удаляет привычку текущего пользователя. Все связанные отметки в `habit_logs` удаляются автоматически на уровне SQLite благодаря `ON DELETE CASCADE`.

- **Авторизация**: `Bearer <JWT>`.
- **Path-параметры**: `id` — UUID привычки.
- **Ответ `200 OK`**:

```json
{
  "deleted": true,
  "id": "c7d8e9f0-2222-4333-9444-555566667777"
}
```

- **Возможные статусы**: `200 OK`, `401 UNAUTHORIZED`, `404 HABIT_NOT_FOUND`.

---

### 3.11. `POST /api/habits/:id/toggle` — Переключение отметки выполнения

Добавляет отметку выполнения привычки за указанную дату `date` (если её ещё не было) или снимает отметку (если она уже существовала), возвращая обновлённое состояние привычки со стриками. Для привычек в архиве переключение отметок заблокировано (`400 HABIT_ARCHIVED`) до момента восстановления.

- **Авторизация**: `Bearer <JWT>`.
- **Path-параметры**: `id` — UUID привычки.
- **Query-параметры**: `today` *(опционально, `YYYY-MM-DD`)* — текущая локальная дата (верхняя граница допустимых дат).
- **Тело запроса (`application/json`)**:
  - `date` *(опционально, `YYYY-MM-DD`)* — дата для переключения. Если не указана, используется `today`. Если `date > today`, возвращается `400 FUTURE_DATE`.

```json
{
  "date": "2026-04-15"
}
```

- **Ответ `200 OK`**:

```json
{
  "completed": true,
  "date": "2026-04-15",
  "habit": {
    "id": "b1c2d3e4-1111-4222-8333-444455556666",
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "title": "Утренняя пробежка",
    "description": "30 минут в лёгком темпе",
    "category": "sport",
    "color": "#10b981",
    "icon": "dumbbell",
    "targetDaysPerWeek": 5,
    "isArchived": false,
    "archivedAt": null,
    "createdAt": "2026-04-01T07:00:00.000Z",
    "updatedAt": "2026-04-01T07:00:00.000Z",
    "currentStreak": 3,
    "bestStreak": 7,
    "completedToday": true,
    "weeklyProgress": {
      "completed": 3,
      "target": 5,
      "percentage": 60
    },
    "completedDates": [
      "2026-04-13",
      "2026-04-14",
      "2026-04-15"
    ],
    "totalCompletions": 12
  }
}
```

- **Возможные статусы**: `200 OK`, `400 VALIDATION_ERROR`, `400 INVALID_DATE`, `400 FUTURE_DATE`, `400 HABIT_ARCHIVED`, `401 UNAUTHORIZED`, `404 HABIT_NOT_FOUND`.

---

### 3.12. `GET /api/stats/overview` — Сводная аналитика

Возвращает агрегированные показатели эффективности пользователя для вкладки «Статистика»: карточки KPI, 84-дневную тепловую карту (12 недель), распределение по дням недели (Пн–Вс), статистику по категориям за 30 дней и рейтинг стабильности привычек.

> **Учёт архивных привычек**: текущие цели (`kpi.totalHabits`, `kpi.completedToday`, `kpi.todayRate`, `kpi.weeklyRate`), `categoryBreakdown` и 30-дневный `habitRankings` рассчитываются только по **активным** привычкам, чтобы приостановленные привычки не занижали текущий процент выполнения. При этом вся накопленная история (`kpi.bestStreak`, `kpi.totalCompletions`, `heatmap`, `weekdayBreakdown`) учитывает отметки всех привычек (активных и архивных).

- **Авторизация**: `Bearer <JWT>`.
- **Query-параметры**: `today` *(опционально, `YYYY-MM-DD`)*.
- **Пример запроса**: `GET /api/stats/overview?today=2026-04-15`
- **Ответ `200 OK`**:

```json
{
  "kpi": {
    "totalHabits": 3,
    "completedToday": 2,
    "todayRate": 67,
    "weeklyRate": 80,
    "bestStreak": 14,
    "totalCompletions": 42
  },
  "heatmap": [
    {
      "date": "2026-01-22",
      "count": 0,
      "totalHabits": 3,
      "level": 0
    },
    {
      "date": "2026-04-15",
      "count": 2,
      "totalHabits": 3,
      "level": 3
    }
  ],
  "weekdayBreakdown": [
    { "dayIndex": 0, "label": "Пн", "count": 8, "rate": 67 },
    { "dayIndex": 1, "label": "Вт", "count": 9, "rate": 75 },
    { "dayIndex": 2, "label": "Ср", "count": 10, "rate": 83 },
    { "dayIndex": 3, "label": "Чт", "count": 7, "rate": 58 },
    { "dayIndex": 4, "label": "Пт", "count": 6, "rate": 50 },
    { "dayIndex": 5, "label": "Сб", "count": 1, "rate": 8 },
    { "dayIndex": 6, "label": "Вс", "count": 1, "rate": 8 }
  ],
  "categoryBreakdown": [
    {
      "category": "sport",
      "habitCount": 1,
      "completionsLast30Days": 18,
      "rate": 84
    }
  ],
  "habitRankings": [
    {
      "id": "b1c2d3e4-1111-4222-8333-444455556666",
      "title": "Утренняя пробежка",
      "category": "sport",
      "color": "#10b981",
      "icon": "dumbbell",
      "currentStreak": 3,
      "bestStreak": 14,
      "completionRate30Days": 84,
      "totalCompletions": 25
    }
  ]
}
```

> **Уровни интенсивности `HeatmapDay.level`**: `0` — нет отметок; `1` — до 25% привычек; `2` — до 50%; `3` — до 75%; `4` — более 75% привычек пользователя за день.

- **Возможные статусы**: `200 OK`, `400 INVALID_DATE`, `401 UNAUTHORIZED`.

---

### 3.13. `GET /api/achievements` — Достижения и 30-дневная тепловая карта

Эндпоинт системы геймификации. Рассчитывает прогресс по всем 8 достижениям пользователя, автоматически сохраняет впервые выполненные награды в таблицу `achievements` (с фиксацией `unlockedAt`), возвращает сводку прогресса и 30-дневную тепловую карту активности (`monthlyHeatmap`).

- **Авторизация**: `Bearer <JWT>`.
- **Query-параметры**: `today` *(опционально, `YYYY-MM-DD`)*.
- **Пример запроса**: `GET /api/achievements?today=2026-04-15`

#### Каталог достижений (в фиксированном порядке)

| Код (`code`) | Название (`title`) | Описание (`description`) | Иконка (`icon`) | Цель (`target`) | Правило расчёта прогресса |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `first_habit` | Первая привычка | Создайте свою первую привычку в трекере | `sparkles` | `1` | Количество созданных привычек пользователя. |
| `first_checkin` | Первый шаг | Отметьте выполнение привычки в первый раз | `check-circle` | `1` | Общее число отметок выполнения (`completed_date <= today`). |
| `habit_collector` | Коллекционер привычек | Создайте 5 привычек для разных сфер жизни | `layers` | `5` | Количество созданных привычек пользователя. |
| `streak_3` | Разгон: 3 дня подряд | Достигните серии из 3 дней подряд по любой привычке | `flame` | `3` | Максимальная серия (`bestStreak`) среди всех привычек (`<= today`). |
| `streak_7` | Серия 7 дней | Поддерживайте непрерывную серию 7 дней подряд | `flame` | `7` | Максимальная серия (`bestStreak`) среди всех привычек (`<= today`). |
| `streak_30` | Железная дисциплина | Достигните серии из 30 дней подряд по одной привычке | `trophy` | `30` | Максимальная серия (`bestStreak`) среди всех привычек (`<= today`). |
| `perfect_week` | Идеальная неделя | Выполните недельную цель на 100% по всем привычкам за календарную неделю | `award` | `100` | Максимальный средний процент выполнения недельных целей (Пн–Вс) по всем активным привычкам пользователя (`0..100`). |
| `completions_50` | Мастер регулярности | Сделайте 50 отметок выполнения привычек за всё время | `star` | `50` | Суммарное количество отметок выполнения привычек (`<= today`). |

> Если достижение было разблокировано ранее и сохранено в таблице `achievements`, оно остаётся разблокированным навсегда (`unlocked: true`, `progress: target`, `percentage: 100`) с исходной меткой времени `unlockedAt`.

- **Ответ `200 OK`**:

```json
{
  "achievements": [
    {
      "code": "first_habit",
      "title": "Первая привычка",
      "description": "Создайте свою первую привычку в трекере",
      "icon": "sparkles",
      "unlocked": true,
      "unlockedAt": "2026-04-01T07:00:05.120Z",
      "progress": 1,
      "target": 1,
      "percentage": 100
    },
    {
      "code": "first_checkin",
      "title": "Первый шаг",
      "description": "Отметьте выполнение привычки в первый раз",
      "icon": "check-circle",
      "unlocked": true,
      "unlockedAt": "2026-04-01T18:20:10.450Z",
      "progress": 1,
      "target": 1,
      "percentage": 100
    },
    {
      "code": "habit_collector",
      "title": "Коллекционер привычек",
      "description": "Создайте 5 привычек для разных сфер жизни",
      "icon": "layers",
      "unlocked": false,
      "unlockedAt": null,
      "progress": 3,
      "target": 5,
      "percentage": 60
    }
  ],
  "summary": {
    "unlockedCount": 2,
    "totalCount": 8,
    "completionPercentage": 25
  },
  "monthlyHeatmap": [
    {
      "date": "2026-03-17",
      "count": 0,
      "totalHabits": 3,
      "level": 0
    },
    {
      "date": "2026-04-15",
      "count": 2,
      "totalHabits": 3,
      "level": 3
    }
  ]
}
```

- **Возможные статусы**: `200 OK`, `400 INVALID_DATE`, `401 UNAUTHORIZED`.

---

### 3.14. `GET /api/export` — Экспорт истории привычек в CSV

Выгружает полную историю выполнения всех привычек текущего пользователя — включая архивные (`completed_date <= today`) — в формате **CSV (RFC 4180)**, отсортированную по дате выполнения по убыванию (`completed_date DESC`) и названию привычки по алфавиту (`title ASC`).

- **Авторизация**: `Bearer <JWT>`.
- **Query-параметры**: `today` *(опционально, `YYYY-MM-DD`)* — используется как верхняя граница дат выгрузки и включается в имя скачиваемого файла.
- **Пример запроса**: `GET /api/export?today=2026-04-15`
- **Заголовки ответа**:

```http
Content-Type: text/csv; charset=utf-8
Content-Disposition: attachment; filename="habits-export-2026-04-15.csv"
```

- **Колонки CSV**:
  1. `completed_date` — календарная дата выполнения (`YYYY-MM-DD`);
  2. `habit_id` — UUID привычки;
  3. `habit_title` — название привычки (значения с запятыми, кавычками или переносами строк экранируются двойными кавычками по RFC 4180);
  4. `category` — код категории (`health`, `sport`, `learning`, `work`, `mindfulness`, `other`);
  5. `target_days_per_week` — целевое число дней в неделю (`1..7`);
  6. `logged_at` — точная метка времени создания записи (`habit_logs.created_at`, ISO-8601 UTC).

- **Пример ответа `200 OK` (`text/csv`)**:

```csv
completed_date,habit_id,habit_title,category,target_days_per_week,logged_at
2026-04-15,b1c2d3e4-1111-4222-8333-444455556666,Утренняя пробежка,sport,5,2026-04-15T06:45:12.300Z
2026-04-14,c7d8e9f0-2222-4333-9444-555566667777,"Чтение, конспекты и ""заметки""",learning,5,2026-04-14T20:10:04.050Z
```

> Если у пользователя ещё нет ни одной отметки, эндпоинт возвращает `200 OK` только со строкой заголовков, завершённой символом `\n`.

- **Возможные статусы**: `200 OK`, `400 INVALID_DATE`, `401 UNAUTHORIZED`.

---

## 4. Установка, настройка `.env`, запуск и тестирование

### Системные требования

- **Node.js `>= 22.13`** (используется встроенный модуль `node:sqlite`, проверено на `v24.16.0`, компиляторы C++ / `node-gyp` не требуются).
- **npm** с поддержкой workspaces (поставляется вместе с Node.js).

### Установка зависимостей

Из корня репозитория выполните:

```powershell
npm install
```

### Настройка переменных окружения (`.env`)

При локальной разработке сервер работает «из коробки» с безопасными значениями по умолчанию. Для кастомизации или production-развёртывания скопируйте шаблон `.env.example` в `.env`:

```powershell
Copy-Item .env.example .env
```

| Переменная | Значение по умолчанию | Описание |
| :--- | :--- | :--- |
| `PORT` | `4000` | HTTP-порт Express-сервера. |
| `JWT_SECRET` | `dev-habits-tracker-secret-key` | Секретный ключ подписи JWT-токенов (в production обязательно замените на криптостойкую строку). |
| `DB_PATH` | `server/data/habits.db` | Путь к файлу базы данных SQLite (каталог создаётся автоматически при старте). |

### Запуск в режиме разработки (Development)

```powershell
npm run dev
```

Команда через `concurrently` поднимает оба процесса одновременно:
- **Backend API** (`tsx watch`): `http://localhost:4000`
- **Frontend SPA** (Vite dev server с HMR и прокси `/api`): `http://localhost:5173`

### Сборка и запуск в Production-режиме

```powershell
# Сборка TypeScript бэкенда (server/dist) и статики фронтенда (client/dist)
npm run build

# Запуск единого Express-сервера, раздающего REST API и SPA-клиент на порту 4000
npm start
```

После запуска приложение целиком доступно по адресу `http://localhost:4000`.

### Проверка типов и запуск тестов

```powershell
# Статическая проверка типов TypeScript во всех пакетах
npm run typecheck

# Запуск всех тестов (backend + frontend)
npm test

# Запуск тестов по отдельности
npm run test:server
npm run test:client
```

- **Backend-тесты** (`server/src/__tests__/`): Vitest + Supertest на изолированной `:memory:` SQLite БД (расчёт стриков, авторизация, CRUD привычек, достижения, CSV-экспорт и строгая изоляция пользователей).
- **Frontend-тесты** (`client/src/__tests__/`): Vitest + React Testing Library + `user-event` в окружении `jsdom` (формы, карточки, модальные окна, дашборд статистики, экран достижений и CSV-выгрузки).
