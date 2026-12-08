import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { AuthUserPayload } from '../types/index.js';
import { AppError } from '../types/index.js';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
    }
  }
}

export function signToken(payload: AuthUserPayload, jwtSecret: string): string {
  return jwt.sign(payload, jwtSecret, { expiresIn: '7d' });
}

export function createAuthMiddleware(jwtSecret: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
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

    try {
      const decoded = jwt.verify(token, jwtSecret) as AuthUserPayload;
      if (!decoded || typeof decoded.id !== 'string' || typeof decoded.email !== 'string') {
        next(new AppError(401, 'Недействительный токен авторизации', 'INVALID_TOKEN'));
        return;
      }
      req.user = {
        id: decoded.id,
        email: decoded.email,
        name: decoded.name,
      };
      next();
    } catch {
      next(new AppError(401, 'Недействительный или просроченный токен', 'INVALID_TOKEN'));
    }
  };
}
