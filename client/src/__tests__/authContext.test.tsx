import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { apiClient, getAccessToken, setAccessToken } from '../api/client';
import { AuthForm } from '../components/AuthForm';
import { AuthProvider, useAuth } from '../context/AuthContext';
import type { User } from '../types';
import {
  authMock,
  emitAuthEvent,
  makeSession,
  resetSupabaseMock,
} from './supabaseMock';

vi.mock('../api/supabase', async () => (await import('./supabaseMock')).supabaseModule);

const MOCK_USER: User = {
  id: 'u-1',
  name: 'Елена',
  email: 'elena@example.com',
  createdAt: '2026-12-01T00:00:00Z',
};

function Harness() {
  const { user, loading, login, register, logout } = useAuth();
  if (loading) return <div data-testid="loading">Загрузка</div>;
  if (!user) return <AuthForm onLogin={login} onRegister={register} />;
  return (
    <div>
      <span data-testid="user">{user.name}</span>
      <button type="button" onClick={logout}>
        Выйти
      </button>
    </div>
  );
}

function renderHarness() {
  return render(
    <StrictMode>
      <AuthProvider>
        <Harness />
      </AuthProvider>
    </StrictMode>,
  );
}

describe('AuthProvider (Supabase Auth)', () => {
  let meSpy: MockInstance<typeof apiClient.me>;

  beforeEach(() => {
    setAccessToken(null);
    resetSupabaseMock(null);
    meSpy = vi.spyOn(apiClient, 'me').mockResolvedValue({ user: MOCK_USER });
  });

  afterEach(() => {
    meSpy.mockRestore();
    setAccessToken(null);
  });

  it('shows the login form when there is no session and does not call /api/auth/me', async () => {
    renderHarness();
    expect(await screen.findByRole('button', { name: 'Войти в аккаунт' })).toBeInTheDocument();
    expect(meSpy).not.toHaveBeenCalled();
  });

  it('restores an existing session and loads the profile', async () => {
    resetSupabaseMock(makeSession('restored-token'));
    renderHarness();
    expect(await screen.findByTestId('user')).toHaveTextContent('Елена');
    expect(getAccessToken()).toBe('restored-token');
    expect(meSpy).toHaveBeenCalledTimes(1);
  });

  it('logs in with signInWithPassword and stores the access token', async () => {
    authMock.signInWithPassword.mockResolvedValue({
      data: { session: makeSession('login-token') },
      error: null,
    });
    const user = userEvent.setup();
    renderHarness();

    await user.type(await screen.findByLabelText('Email'), 'elena@example.com');
    await user.type(screen.getByLabelText('Пароль'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Войти в аккаунт' }));

    expect(await screen.findByTestId('user')).toHaveTextContent('Елена');
    expect(authMock.signInWithPassword).toHaveBeenCalledWith({
      email: 'elena@example.com',
      password: 'secret123',
    });
    expect(getAccessToken()).toBe('login-token');
  });

  it('shows a Russian message for invalid credentials', async () => {
    authMock.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' },
    });
    const user = userEvent.setup();
    renderHarness();

    await user.type(await screen.findByLabelText('Email'), 'elena@example.com');
    await user.type(screen.getByLabelText('Пароль'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Войти в аккаунт' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Неверный email или пароль');
    expect(meSpy).not.toHaveBeenCalled();
  });

  it('registers with the name in user metadata', async () => {
    authMock.signUp.mockResolvedValue({
      data: { session: makeSession('signup-token'), user: { identities: [{ id: 'i' }] } },
      error: null,
    });
    const user = userEvent.setup();
    renderHarness();

    await user.click(await screen.findByRole('tab', { name: 'Регистрация' }));
    await user.type(screen.getByLabelText('Имя'), 'Елена');
    await user.type(screen.getByLabelText('Email'), 'elena@example.com');
    await user.type(screen.getByLabelText('Пароль'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Создать аккаунт' }));

    expect(await screen.findByTestId('user')).toHaveTextContent('Елена');
    expect(authMock.signUp).toHaveBeenCalledWith({
      email: 'elena@example.com',
      password: 'secret123',
      options: { data: { name: 'Елена' } },
    });
  });

  it('asks to confirm email when signUp returns no session', async () => {
    authMock.signUp.mockResolvedValue({
      data: { session: null, user: { identities: [{ id: 'i' }] } },
      error: null,
    });
    const user = userEvent.setup();
    renderHarness();

    await user.click(await screen.findByRole('tab', { name: 'Регистрация' }));
    await user.type(screen.getByLabelText('Имя'), 'Елена');
    await user.type(screen.getByLabelText('Email'), 'elena@example.com');
    await user.type(screen.getByLabelText('Пароль'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Создать аккаунт' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Подтвердите email');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Войти в аккаунт' })).toBeInTheDocument();
  });

  it('reports an already registered email', async () => {
    authMock.signUp.mockResolvedValue({
      data: { session: null, user: { identities: [] } },
      error: null,
    });
    const user = userEvent.setup();
    renderHarness();

    await user.click(await screen.findByRole('tab', { name: 'Регистрация' }));
    await user.type(screen.getByLabelText('Имя'), 'Елена');
    await user.type(screen.getByLabelText('Email'), 'elena@example.com');
    await user.type(screen.getByLabelText('Пароль'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Создать аккаунт' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('уже зарегистрирован');
  });

  it('logs out via supabase.auth.signOut and clears the token', async () => {
    resetSupabaseMock(makeSession('t1'));
    const user = userEvent.setup();
    renderHarness();

    await user.click(await screen.findByRole('button', { name: 'Выйти' }));
    expect(authMock.signOut).toHaveBeenCalled();
    expect(getAccessToken()).toBeNull();
    expect(await screen.findByRole('button', { name: 'Войти в аккаунт' })).toBeInTheDocument();
  });

  it('picks up refreshed tokens from onAuthStateChange', async () => {
    resetSupabaseMock(makeSession('old-token'));
    renderHarness();
    await screen.findByTestId('user');

    act(() => emitAuthEvent('TOKEN_REFRESHED', makeSession('new-token')));
    await waitFor(() => expect(getAccessToken()).toBe('new-token'));
  });

  it('returns to the login form when the session ends in another tab', async () => {
    resetSupabaseMock(makeSession('t1'));
    renderHarness();
    await screen.findByTestId('user');

    act(() => emitAuthEvent('SIGNED_OUT', null));
    expect(await screen.findByRole('button', { name: 'Войти в аккаунт' })).toBeInTheDocument();
    expect(getAccessToken()).toBeNull();
  });

  it('drops the session when the API rejects the profile request', async () => {
    resetSupabaseMock(makeSession('bad-token'));
    meSpy.mockRejectedValue(new Error('401'));
    renderHarness();

    expect(await screen.findByRole('button', { name: 'Войти в аккаунт' })).toBeInTheDocument();
    expect(authMock.signOut).toHaveBeenCalled();
  });

  it('unsubscribes from auth events on unmount', async () => {
    const { unmount } = renderHarness();
    await screen.findByRole('button', { name: 'Войти в аккаунт' });
    unmount();
    // Событие после размонтирования не должно приводить к ошибкам
    expect(() => emitAuthEvent('SIGNED_OUT', null)).not.toThrow();
  });
});
