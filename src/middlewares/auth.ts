import type { NextFunction, Request, Response } from 'express';
import type { Role } from '../../generated/prisma/client';
import { forbidden, unauthorized } from '../lib/errors.js';
import prisma from '../lib/prisma.js';
import { verifyToken, type AuthPayload } from '../lib/auth.js';

export function currentAuth(res: Response): AuthPayload {
  return res.locals['auth'] as AuthPayload;
}

export function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw unauthorized();
  }

  try {
    res.locals['auth'] = verifyToken(token);
  } catch {
    throw unauthorized();
  }

  next();
}

/**
 * Use after `authenticate`. The JWT does not carry the verified flag (it would
 * be stale for up to 15 minutes), so this reads it from the database.
 */
export async function requireVerified(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: currentAuth(res).id },
    select: { emailVerifiedAt: true },
  });

  if (!user) {
    throw unauthorized();
  }

  if (!user.emailVerifiedAt) {
    throw forbidden('Email not verified');
  }

  next();
}

export function requireRole(role: Role) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    if (currentAuth(res).role !== role) {
      throw forbidden();
    }

    next();
  };
}
