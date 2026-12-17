import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  apiClient,
  isAbortError,
  setAccessToken,
  setUnauthorizedHandler,
} from '../api/client';
import { EmailConfirmationRequiredError, mapAuthError } from '../api/authErrors';
import { supabase } from '../api/supabase';
import type { User } from '../types';

export interface AuthContextValue {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  updateAvatar: (avatarUrl: string | null) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setToken(null);
    setUser(null);
    setLoading(false);
  }, []);

  const logout = useCallback(() => {
    clearSession();
    supabase.auth.signOut().catch(() => {
      // Локальная сессия уже сброшена; сетевые ошибки выхода не критичны.
    });
  }, [clearSession]);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const isStale = () => cancelled || controller.signal.aborted;

    // Автообновление токена и выход из другой вкладки приходят через onAuthStateChange.
    // Внутри колбэка не вызываем методы supabase.auth (риск взаимоблокировки).
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === 'SIGNED_OUT' || !session) {
        if (event === 'SIGNED_OUT') {
          clearSession();
        }
        return;
      }
      setAccessToken(session.access_token);
      setToken(session.access_token);
    });

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (isStale()) return;
        const session = data.session;
        if (!session) {
          setLoading(false);
          return;
        }
        setAccessToken(session.access_token);
        try {
          const res = await apiClient.me({ signal: controller.signal });
          if (isStale()) return;
          setToken(session.access_token);
          setUser(res.user);
        } catch (err) {
          if (isStale() || isAbortError(err)) return;
          clearSession();
          supabase.auth.signOut().catch(() => {});
          return;
        }
        setLoading(false);
      })
      .catch(() => {
        if (!isStale()) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      subscription.subscription.unsubscribe();
    };
  }, [clearSession]);

  const loadProfile = useCallback(
    async (accessToken: string) => {
      setAccessToken(accessToken);
      try {
        const res = await apiClient.me();
        setToken(accessToken);
        setUser(res.user);
        setLoading(false);
      } catch (err) {
        clearSession();
        supabase.auth.signOut().catch(() => {});
        throw err;
      }
    },
    [clearSession],
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.session) {
        throw mapAuthError(error);
      }
      await loadProfile(data.session.access_token);
    },
    [loadProfile],
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { name } },
      });
      if (error) {
        throw mapAuthError(error);
      }
      // Supabase при уже существующем email (с включённым подтверждением) не возвращает ошибку,
      // а отдаёт «пустого» пользователя без identities.
      if (data.user && data.user.identities && data.user.identities.length === 0) {
        throw mapAuthError({ code: 'user_already_exists' });
      }
      if (!data.session) {
        // Включено подтверждение email: сессии нет до перехода по ссылке из письма.
        throw new EmailConfirmationRequiredError();
      }
      await loadProfile(data.session.access_token);
    },
    [loadProfile],
  );

  const updateAvatar = useCallback(async (avatarUrl: string | null) => {
    const res = await apiClient.updateAvatar(avatarUrl);
    setUser(res.user);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, token, loading, login, register, updateAvatar, logout }),
    [user, token, loading, login, register, updateAvatar, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
