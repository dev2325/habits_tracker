import { vi } from 'vitest';

export interface FakeSession {
  access_token: string;
  user: { id: string; email: string };
}

type Listener = (event: string, session: FakeSession | null) => void;

const listeners = new Set<Listener>();

export const authMock = {
  getSession: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
};

/** Подмена модуля `../api/supabase`: vi.mock('../api/supabase', () => supabaseModule). */
export const supabaseModule = { supabase: { auth: authMock } };

export function makeSession(accessToken = 'mock-jwt-token'): FakeSession {
  return { access_token: accessToken, user: { id: 'u-1', email: 'elena@example.com' } };
}

/** Сбрасывает моки; `session` — то, что вернёт getSession() (null — гость). */
export function resetSupabaseMock(session: FakeSession | null = null): void {
  listeners.clear();
  authMock.getSession.mockReset().mockResolvedValue({ data: { session }, error: null });
  authMock.signInWithPassword.mockReset();
  authMock.signUp.mockReset();
  authMock.signOut.mockReset().mockResolvedValue({ error: null });
  authMock.onAuthStateChange.mockReset().mockImplementation((cb: Listener) => {
    listeners.add(cb);
    return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
  });
}

export function emitAuthEvent(event: string, session: FakeSession | null): void {
  for (const cb of [...listeners]) cb(event, session);
}
