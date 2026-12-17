import { vi } from 'vitest';

export interface FakeSession {
  access_token: string;
  user: { id: string; email: string };
}

type Listener = (event: string, session: FakeSession | null) => void;
type RealtimeHandler = (payload: unknown) => void;

const listeners = new Set<Listener>();
const realtimeHandlers = new Map<string, Set<RealtimeHandler>>();

export const authMock = {
  getSession: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
};

export const realtimeMock = {
  channel: vi.fn(),
  removeChannel: vi.fn(),
};

/** Подмена модуля `../api/supabase`: vi.mock('../api/supabase', async () => (await import('./supabaseMock')).supabaseModule). */
export const supabaseModule = {
  supabase: {
    auth: authMock,
    channel: realtimeMock.channel,
    removeChannel: realtimeMock.removeChannel,
  },
};

export function makeSession(accessToken = 'mock-jwt-token'): FakeSession {
  return { access_token: accessToken, user: { id: 'u-1', email: 'elena@example.com' } };
}

/** Сбрасывает моки; `session` — то, что вернёт getSession() (null — гость). */
export function resetSupabaseMock(session: FakeSession | null = null): void {
  listeners.clear();
  realtimeHandlers.clear();
  authMock.getSession.mockReset().mockResolvedValue({ data: { session }, error: null });
  authMock.signInWithPassword.mockReset();
  authMock.signUp.mockReset();
  authMock.signOut.mockReset().mockResolvedValue({ error: null });
  authMock.onAuthStateChange.mockReset().mockImplementation((cb: Listener) => {
    listeners.add(cb);
    return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
  });

  realtimeMock.removeChannel.mockReset().mockResolvedValue('ok');
  realtimeMock.channel.mockReset().mockImplementation((name: string) => {
    const channelObj = {
      name,
      on: vi.fn(
        (_type: string, filter: { table?: string }, cb: RealtimeHandler) => {
          const key = filter?.table ?? '*';
          let set = realtimeHandlers.get(key);
          if (!set) {
            set = new Set();
            realtimeHandlers.set(key, set);
          }
          set.add(cb);
          return channelObj;
        },
      ),
      subscribe: vi.fn(() => channelObj),
    };
    return channelObj;
  });
}

export function emitAuthEvent(event: string, session: FakeSession | null): void {
  for (const cb of [...listeners]) cb(event, session);
}

export function emitRealtimeChange(table: string, payload: unknown = {}): void {
  for (const cb of [...(realtimeHandlers.get(table) ?? [])]) {
    cb(payload);
  }
}
