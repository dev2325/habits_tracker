import type {
  AchievementsResponse,
  Habit,
  HabitInput,
  StatsOverview,
  User,
} from '../types';
import { getLocalToday } from '../utils/dates';

const TOKEN_STORAGE_KEY = 'habits_tracker_token';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = 'ApiError';
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or SSR issues
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  { skipAuthHandling = false } = {},
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  const contentType = response.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    if (response.status === 401 && !skipAuthHandling && unauthorizedHandler) {
      unauthorizedHandler();
    }
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      `Ошибка запроса (${response.status})`;
    const code = data && typeof data.code === 'string' ? data.code : undefined;
    throw new ApiError(response.status, message, code);
  }

  return data as T;
}

export const apiClient = {
  async register(payload: { name: string; email: string; password: string }) {
    return request<{ token: string; user: User }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      { skipAuthHandling: true },
    );
  },

  async login(payload: { email: string; password: string }) {
    return request<{ token: string; user: User }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      { skipAuthHandling: true },
    );
  },

  async me() {
    return request<{ user: User }>('/api/auth/me', {}, { skipAuthHandling: true });
  },

  async getHabits(
    today: string = getLocalToday(),
    status: 'active' | 'archived' | 'all' = 'all',
  ) {
    const res = await request<{ habits: Habit[] }>(
      `/api/habits?today=${encodeURIComponent(today)}&status=${encodeURIComponent(status)}`,
    );
    return res.habits;
  },

  async archiveHabit(id: string, today: string = getLocalToday()) {
    const res = await request<{ habit: Habit }>(
      `/api/habits/${encodeURIComponent(id)}/archive?today=${encodeURIComponent(today)}`,
      {
        method: 'PATCH',
      },
    );
    return res.habit;
  },

  async restoreHabit(id: string, today: string = getLocalToday()) {
    const res = await request<{ habit: Habit }>(
      `/api/habits/${encodeURIComponent(id)}/restore?today=${encodeURIComponent(today)}`,
      {
        method: 'PATCH',
      },
    );
    return res.habit;
  },

  async createHabit(input: HabitInput, today: string = getLocalToday()) {
    const res = await request<{ habit: Habit }>(
      `/api/habits?today=${encodeURIComponent(today)}`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    return res.habit;
  },

  async updateHabit(id: string, input: Partial<HabitInput>, today: string = getLocalToday()) {
    const res = await request<{ habit: Habit }>(
      `/api/habits/${encodeURIComponent(id)}?today=${encodeURIComponent(today)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    );
    return res.habit;
  },

  async deleteHabit(id: string) {
    return request<{ deleted: boolean; id: string }>(
      `/api/habits/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      },
    );
  },

  async toggleHabit(id: string, date: string, today: string = getLocalToday()) {
    return request<{ completed: boolean; date: string; habit: Habit }>(
      `/api/habits/${encodeURIComponent(id)}/toggle?today=${encodeURIComponent(today)}`,
      {
        method: 'POST',
        body: JSON.stringify({ date }),
      },
    );
  },

  async getStatsOverview(today: string = getLocalToday()) {
    return request<StatsOverview>(
      `/api/stats/overview?today=${encodeURIComponent(today)}`,
    );
  },

  async getAchievements(today: string = getLocalToday()) {
    return request<AchievementsResponse>(
      `/api/achievements?today=${encodeURIComponent(today)}`,
    );
  },

  async exportHabitsCsv(
    today: string = getLocalToday(),
  ): Promise<{ csvText: string; filename: string }> {
    const token = getStoredToken();
    const headers = new Headers();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const response = await fetch(`/api/export?today=${encodeURIComponent(today)}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      if (response.status === 401 && unauthorizedHandler) {
        unauthorizedHandler();
      }
      const contentType = response.headers.get('content-type') ?? '';
      const data = contentType.includes('application/json')
        ? await response.json().catch(() => null)
        : null;
      const message =
        (data && typeof data.error === 'string' && data.error) ||
        `Не удалось экспортировать CSV (${response.status})`;
      const code = data && typeof data.code === 'string' ? data.code : undefined;
      throw new ApiError(response.status, message, code);
    }

    const disposition = response.headers.get('content-disposition') ?? '';
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;\s]+)/i);
    const quotedMatch = disposition.match(/filename="([^"]+)"/i);
    const plainMatch = disposition.match(/filename=([^;\s]+)/i);
    const extracted =
      (utf8Match && decodeURIComponent(utf8Match[1])) ||
      (quotedMatch && quotedMatch[1]) ||
      (plainMatch && plainMatch[1]);
    const filename = extracted ? extracted.trim() : `habits-export-${today}.csv`;

    const csvText = await response.text();
    return { csvText, filename };
  },
};
