import type { NextFunction, Request, Response } from 'express';
import { AuthUnavailableError, verifyToken, type AuthPayload, type Role } from '../lib/auth.js';
import { forbidden, HttpError, unauthorized } from '../lib/errors.js';

export function currentAuth(res: Response): AuthPayload {
  return res.locals['auth'] as AuthPayload;
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw unauthorized();
  }

  try {
    res.locals['auth'] = await verifyToken(token);
  } catch (error) {
    if (error instanceof AuthUnavailableError) {
      console.error(error.cause ?? error);
      throw new HttpError(503, 'Auth service unavailable');
    }
    throw unauthorized();
  }

  next();
}

// Use after authenticate.
export const requireRole =
  (...roles: Role[]) =>
  (_req: Request, res: Response, next: NextFunction): void => {
    if (!roles.includes(currentAuth(res).role)) {
      throw forbidden();
    }
    next();
  };
