# Habits Tracker

Веб-приложение для трекинга привычек, аналитики прогресса и геймификации на стеке **React 19 + TypeScript + Vite 6** и **Node.js + Express 5 + Supabase (Postgres, Auth, RLS)**.

> Подробное описание всех REST-эндпоинтов, схемы таблиц SQLite и примеров запросов/ответов доступно в **[API_DOCS.md](./API_DOCS.md)**.

## Возможности

- **Авторизация и изоляция данных**: регистрация и вход через Supabase Auth, проверка Supabase JWT на сервере, RLS в Postgres, строгая привязка привычек, отметок и наград к `user_id`.
- **Управление привычками и архивация**: создание, редактирование, перенос в архив без потери истории/наград, восстановление и удаление привычек с категориями, акцентными цветами, иконками и недельной целью (`1–7` дней в неделю).
- **Ежедневные и недельные отметки**: быстрый чек-ин за сегодня и интерактивная 7-дневная полоса для отметки прошлых дней (с защитой от отметок на будущие даты и проблем часовых поясов).
- **Система геймификации**: 8 достижений («Первая привычка», «Первый шаг», «Коллекционер привычек», серии `3` / `7` / `30` дней, «Идеальная неделя», «Мастер регулярности») с наглядными прогресс-барами, фильтрацией («Все», «Полученные», «Заблокированные») и постоянным сохранением открытых наград в таблице `achievements` SQLite.
- **Вкладка «Достижения и Аналитика» и экспорт в CSV**: сводная панель прогресса наград, месячная (30-дневная) тепловая карта активности в стиле GitHub Contributions (сетка Пн–Вс с 5 уровнями интенсивности) и выгрузка всей истории выполнения привычек в CSV-файл (`GET /api/export`, совместимо с Excel / UTF-8).
- **Расширенная статистика**: расчёт текущей и лучшей серий, прогресса цели на неделю, 12-недельной тепловой карты активности (`84` дня), графика по дням недели, разбивки по категориям и рейтинга стабильности за 30 дней.
- **Автоматические тесты**: unit- и integration-тесты бэкенда (Vitest + Supertest + `:memory:` SQLite) и компонентные/пользовательские тесты фронтенда (Vitest + React Testing Library + `user-event`).

## Структура монорепозитория

Проект организован на базе **npm workspaces**:

```text
habits_tracker/
├── server/                       # Backend: Express 5 + TypeScript + встроенный node:sqlite + Zod
│   └── src/
│       ├── db/database.ts        # Инициализация SQLite (users, habits, habit_logs, achievements)
│       ├── middleware/auth.ts    # Верификация Bearer JWT
│       ├── services/             # streakService.ts (стрики/даты UTC) и achievementService.ts (награды)
│       ├── routes/               # auth, habits, stats, achievements, export (CSV)
│       └── __tests__/            # Unit- и integration-тесты API на :memory: БД
├── client/                       # Frontend: React 19 + TypeScript + Vite 6 + lucide-react
│   └── src/
│       ├── api/client.ts         # Типизированный HTTP-клиент и скачивание CSV
│       ├── components/           # Карточки привычек, модальные окна, тепловые карты, дашборды, достижения
│       ├── context/AuthContext.tsx
│       ├── styles/index.css      # Дизайн-токены и адаптивные стили
│       └── __tests__/            # Компонентные тесты UI (Vitest + Testing Library)
├── docs/
│   └── implementation_plan.md    # Архитектурный план и структура системы
├── API_DOCS.md                   # Полный справочник по REST API, БД и кодам ошибок
├── .env.example                  # Шаблон переменных окружения
└── package.json                  # Корневые скрипты npm workspaces
```

## Требования

- **Node.js `>= 22.13`** (проверено на `v24.16.0`; `node:sqlite` используется только в тестах бэкенда).
- Проект **Supabase** (Postgres + Auth). Схема и RLS-политики описаны в [docs/supabase_migration_plan.md](./docs/supabase_migration_plan.md).

## Архитектура данных и авторизации (Supabase)

- **Auth**: регистрация, вход, выход и автообновление токена выполняет клиент через `@supabase/supabase-js` (`signUp`, `signInWithPassword`, `signOut`). Эндпоинты `POST /api/auth/register|login` удалены.
- **API**: Express проверяет Supabase JWT (`Authorization: Bearer <access_token>`) и ходит в Postgres с токеном пользователя, поэтому действуют RLS-политики (плюс явный фильтр по `user_id`). `GET /api/auth/me` возвращает профиль из `public.profiles`.
- В клиенте и на сервере используется только **Publishable Key**; `service_role`/secret-ключи в репозиторий и клиент не попадают.
- Если в проекте включено подтверждение email, после регистрации клиент просит подтвердить почту и войти.

## Переменные окружения

Скопируйте [`server/.env.example`](./server/.env.example) в `server/.env` и [`client/.env.example`](./client/.env.example) в `client/.env` (файлы `.env` не коммитятся).

| Переменная | Где | Описание |
| :--- | :--- | :--- |
| `PORT` | server | Порт Express (по умолчанию `4000`). |
| `SUPABASE_URL` | server | URL проекта Supabase. |
| `SUPABASE_PUBLISHABLE_KEY` | server | Publishable Key проекта. |
| `VITE_SUPABASE_URL` | client | URL проекта Supabase. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | client | Publishable Key проекта. |

## Быстрый старт и команды

```powershell
# 1. Установка зависимостей для всех пакетов монорепозитория
npm install

# 2. Запуск в режиме разработки: API (http://localhost:4000) + Vite SPA (http://localhost:5173)
npm run dev

# Проверка типов TypeScript (server + client)
npm run typecheck

# Запуск всех тестов (backend + frontend)
npm test

# Production-сборка сервера и клиента
npm run build

# Запуск production-сервера (раздаёт API и собранный клиент на http://localhost:4000)
npm start
```

## Документация

- **[Документация API и схемы БД (`API_DOCS.md`)](./API_DOCS.md)** — ER-диаграмма, таблицы SQLite, коды ошибок и подробное описание всех 14 эндпоинтов с примерами JSON и CSV.
- **[Архитектурный план (`docs/implementation_plan.md`)](./docs/implementation_plan.md)** — архитектура модулей бэкенда, фронтенда и покрытия тестами.
