# AGENTS.md — Правила проекта Habits Tracker

## 1. Стек и структура монорепозитория

Проект организован как **npm workspaces** (`server`, `client`), целевая среда — **Node.js >= 22.13** (проверено на `v24.16.0`, Windows PowerShell / кроссплатформенно).

- `server/` — Node.js + Express 5 + TypeScript (`ESM` / `NodeNext`) + встроенный `node:sqlite` (`DatabaseSync`), Zod, `bcryptjs`, `jsonwebtoken`, `helmet`, `cors`.
- `client/` — React 19 + TypeScript + Vite 6 + `lucide-react` + CSS с дизайн-токенами (`client/src/styles/index.css`).
- `docs/implementation_plan.md` — зафиксированный архитектурный план проекта.

## 2. База данных и безопасность

- **Только встроенный `node:sqlite`**: не заменять на `better-sqlite3` или `sqlite3` (чтобы избежать зависимости от `node-gyp` и C++ Build Tools на Windows).
- В `server/src/db/database.ts` всегда включать `PRAGMA foreign_keys = ON` (и `WAL` для файловой БД). В тестах использовать `:memory:`.
- **Строгая изоляция пользователей**: все маршруты `/api/habits/*` и `/api/stats/*` защищены JWT middleware (`Authorization: Bearer <token>`). Любые SQL-запросы к `habits` и `habit_logs` должны фильтроваться по `user_id = req.user.id`. Чужие ресурсы должны возвращать `404`.
- Пароли хешируются через `bcryptjs` (10 раундов), `password_hash` никогда не сериализуется в ответах API.
- Входные данные валидируются через **Zod** (`400 VALIDATION_ERROR` при ошибке).

## 3. Доменная логика: даты, недели и стрики

- Формат всех календарных дат в API и БД — строго `YYYY-MM-DD` (проверять через `isValidDateString`, отклоняя несуществующие даты вроде `2026-02-30`).
- **Защита от проблем часовых поясов**:
  - На сервере расчёты дат (`server/src/services/streakService.ts`) выполняются через `Date.UTC`.
  - Клиент передаёт локальную сегодняшнюю дату параметром `?today=YYYY-MM-DD`.
- **Календарная неделя начинается с понедельника (Пн–Вс)**:
  - Это правило действует для расчёта «Цели на неделю» (`calculateWeeklyProgress`), тепловой карты (`ActivityHeatmap`) и графика по дням недели (`buildWeekdayStats`).
  - На карточке привычки отображается скользящая полоса за последние 7 дней (`getLast7Days`), оканчивающаяся сегодняшней датой.
- **Будущие даты запрещены**:
  - На API попытка отметить дату больше `today` возвращает `400 FUTURE_DATE`.
- **Текущая серия (`currentStreak`)** не обнуляется до конца дня, если привычка была выполнена вчера (отсчёт идёт от `today`, либо от `yesterday`).

## 4. Архитектура, UI и доступность

- **Отделение Express-приложения от запуска**: вся сборка роутов и middleware находится в `createApp(db, options)` (`server/src/app.ts`) с возможностью подмены `getToday` для детерминированных тестов; `app.listen()` вызывается только в `server/src/index.ts`.
- **Порты**: backend API — `4000`, Vite dev server — `5173` (с прокси `/api -> http://localhost:4000`). В production Express раздаёт собранный `client/dist`. Перед запуском сервера проверять, не запущено ли уже это же приложение на `4000`/`5173` (`/api/health`), и переиспользовать его вместо запуска дубликата на другом порту.
- **Язык интерфейса**: русский (тексты, ошибки валидации, форматирование дат).
- **Доступность (a11y)**:
  - Модальные окна используют `role="dialog"`, `aria-modal="true"` и закрытие по `Escape`.
  - Не привязывать `<label htmlFor>` к не-формовым элементам (`<div>` и т.д.) — для групп кнопок использовать `role="group"` + `aria-labelledby`.
  - Ошибки форм и API выводить с `role="alert"`.

## 5. Тестирование и критерии готовности (DoD)

- Любое изменение бизнес-логики, эндпоинтов или UI-компонентов должно сопровождаться обновлением или добавлением тестов:
  - Backend: `server/src/__tests__/` (Vitest + Supertest + `:memory:` SQLite), включая проверки валидации, граничных дат и изоляции пользователей.
  - Frontend: `client/src/__tests__/` (Vitest + React Testing Library + `user-event` + `jsdom`).
- Перед завершением задачи обязательно проверять прохождение всех команд без ошибок:

```powershell
npm run typecheck
npm test
npm run build
```

- Не коммитить локальные файлы БД (`server/data/*.db*`), `.env`, `dist/` и `node_modules/`.
- Временные скриншоты и видео браузерного тестирования не сохранять в репозиторий (чтобы не засорять Git) — оставлять в артефактах/кэше Antigravity и прикладывать кликабельные ссылки в отчётах.
- При изменении архитектуры или API поддерживать актуальность `README.md` и `docs/implementation_plan.md`.
