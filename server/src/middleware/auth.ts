import { createClient } from '@supabase/supabase-js';
import type { NextFunction, Request, Response } from 'express';
import type { Repository, RepositoryFactory } from '../db/repository.js';
import type { AuthUserPayload } from '../types/index.js';
import { AppError } from '../types/index.js';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
      accessToken?: string;
      repo?: Repository;
    }
  }
}

export interface VerifiedClaims {
  sub: string;
  email: string;
  name?: string;
}

/** Проверяет access_token Supabase Auth и возвращает claims либо null. */
export type TokenVerifier = (token: string) => Promise<VerifiedClaims | null>;

export interface SupabaseVerifierOptions {
  url: string;
  publishableKey: string;
  fetch?: typeof fetch;
}

/**
 * Верификация через `supabase.auth.getClaims(token)`: локально по JWKS
 * (асимметричные ключи) либо с фолбэком на `getUser(token)` внутри SDK.
 */
export function createSupabaseTokenVerifier(options: SupabaseVerifierOptions): TokenVerifier {
  const client = createClient(options.url, options.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(options.fetch ? { global: { fetch: options.fetch } } : {}),
  });

  return async (token) => {
    try {
      const { data, error } = await client.auth.getClaims(token);
      if (error || !data?.claims) return null;
      const claims = data.claims as Record<string, unknown>;
      if (typeof claims.sub !== 'string' || claims.role !== 'authenticated') return null;

      const email = typeof claims.email === 'string' ? claims.email : '';
      // user_metadata редактируется пользователем: используем только для отображения.
      const meta = claims.user_metadata as { name?: unknown } | undefined;
      const name = typeof meta?.name === 'string' ? meta.name : undefined;
      return { sub: claims.sub, email, name };
    } catch {
      return null;
    }
  };
}

export function createAuthMiddleware(verifyToken: TokenVerifier, repositories: RepositoryFactory) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      next(new AppError(401, 'Требуется авторизация', 'UNAUTHORIZED'));
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      next(new AppError(401, 'Токен авторизации отсутствует', 'UNAUTHORIZED'));
      return;
    }

    const claims = await verifyToken(token);
    if (!claims) {
      next(new AppError(401, 'Недействительный или просроченный токен', 'INVALID_TOKEN'));
      return;
    }

    req.user = {
      id: claims.sub,
      email: claims.email,
      name: claims.name ?? (claims.email.split('@')[0] || ''),
    };
    req.accessToken = token;
    req.repo = repositories.forUser({ userId: claims.sub, accessToken: token });
    next();
  };
}
