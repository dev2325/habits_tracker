import { render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient, getAccessToken, isAbortError, setAccessToken } from '../api/client';
import { AuthProvider, useAuth } from '../context/AuthContext';
import type { User } from '../types';
import { makeSession, resetSupabaseMock } from './supabaseMock';

vi.mock('../api/supabase', async () => (await import('./supabaseMock')).supabaseModule);

const MOCK_USER: User = {
  id: 'u-strict-1',
  name: 'Алексей',
  email: 'alexey@example.com',
  createdAt: '2026-12-15T10:00:00.000Z',
};

function AuthStatusProbe() {
  const { user, loading, logout } = useAuth();
  if (loading) {
    return <div data-testid="auth-loading">Загрузка...</div>;
  }
  if (!user) {
    return <div data-testid="auth-guest">Гость</div>;
  }
  return (
    <div>
      <span data-testid="auth-user">{user.name}</span>
      <button type="button" onClick={logout}>
        Выйти
      </button>
    </div>
  );
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('GET /api/auth/me deduplication & AbortController in StrictMode', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setAccessToken(null);
    resetSupabaseMock(null);
  });

  afterEach(() => {
    setAccessToken(null);
    resetSupabaseMock(null);
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('sends strictly one GET /api/auth/me request when AuthProvider mounts inside React.StrictMode', async () => {
    setAccessToken(null);
    resetSupabaseMock(makeSession('strict-jwt-token'));

    let capturedSignal: AbortSignal | null | undefined;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedSignal = init?.signal;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return makeJsonResponse({ user: MOCK_USER });
    });
    globalThis.fetch = fetchMock as typeof fetch;

    render(
      <StrictMode>
        <AuthProvider>
          <AuthStatusProbe />
        </AuthProvider>
      </StrictMode>,
    );

    expect(screen.getByTestId('auth-loading')).toBeInTheDocument();

    expect(await screen.findByTestId('auth-user')).toHaveTextContent('Алексей');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/me');
    expect(capturedSignal?.aborted).toBe(false);
  });

  it('aborts the underlying fetch via AbortController on real unmount without wiping access token', async () => {
    setAccessToken(null);
    resetSupabaseMock(makeSession('persist-jwt-token'));

    let capturedSignal: AbortSignal | null | undefined;
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          capturedSignal = init?.signal;
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const { unmount } = render(
      <StrictMode>
        <AuthProvider>
          <AuthStatusProbe />
        </AuthProvider>
      </StrictMode>,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(capturedSignal?.aborted).toBe(false);

    unmount();

    await waitFor(() => {
      expect(capturedSignal?.aborted).toBe(true);
    });
    expect(getAccessToken()).toBe('persist-jwt-token');
  });

  it('deduplicates concurrent apiClient.me() calls and allows fresh request after completion', async () => {
    setAccessToken('shared-jwt-token');

    let callCounter = 0;
    const fetchMock = vi.fn(async () => {
      callCounter += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return makeJsonResponse({
        user: { ...MOCK_USER, name: `Пользователь ${callCounter}` },
      });
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const [res1, res2] = await Promise.all([apiClient.me(), apiClient.me()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res1.user.name).toBe('Пользователь 1');
    expect(res2.user.name).toBe('Пользователь 1');

    // A subsequent call after the in-flight request settles makes a new fetch
    const res3 = await apiClient.me();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res3.user.name).toBe('Пользователь 2');
  });

  it('aborts in-flight apiClient.me() immediately when setAccessToken changes or clears the token', async () => {
    setAccessToken('initial-jwt-token');

    let capturedSignal: AbortSignal | null | undefined;
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          capturedSignal = init?.signal;
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const pendingPromise = apiClient.me();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedSignal?.aborted).toBe(false);

    setAccessToken(null);
    resetSupabaseMock(null);
    expect(capturedSignal?.aborted).toBe(true);

    await expect(pendingPromise).rejects.toSatisfy((err) => isAbortError(err));
  });
});
