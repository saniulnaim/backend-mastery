import jwt from 'jsonwebtoken';
import type { ExtendedError } from 'socket.io';

import { verifyToken } from '../../lib/auth.js';
import prisma from '../../lib/prisma.js';
import type { AppSocket } from '../types.js';

export type SocketAuthFailure = 'missing_token' | 'invalid_token' | 'token_expired';

export async function socketAuth(socket: AppSocket, next: (err?: ExtendedError) => void): Promise<void> {
  const token = readToken(socket);

  if (!token) {
    return next(authError('missing_token'));
  }

  try {
    socket.data.user = verifyToken(token);
  } catch (err) {
    // Expired gets its own reason so the client knows to refresh and retry.
    const reason = err instanceof jwt.TokenExpiredError ? 'token_expired' : 'invalid_token';
    return next(authError(reason));
  }

  // verifyToken already checked the signature, so decoding here is safe.
  const { exp } = jwt.decode(token) as { exp: number };
  socket.data.tokenExpiresAt = exp * 1000;

  // The JWT has no name, so read it once here for "Alice joined" notifications.
  const { id } = socket.data.user;
  try {
    const user = await prisma.user.findUnique({ where: { id }, select: { name: true } });
    socket.data.name = user?.name ?? `User #${id}`;
  } catch {
    socket.data.name = `User #${id}`;
  }

  next();
}

// Where the client can put the token:
//   1. io(url, { auth: { token } })            <- recommended, works in browsers
//   2. Authorization: Bearer <token> header    <- Node clients, Postman
// Browsers cannot set custom headers on a WebSocket, which is why (1) exists.
function readToken(socket: AppSocket): string | undefined {
  const fromAuth: unknown = socket.handshake.auth['token'];
  if (typeof fromAuth === 'string' && fromAuth.length > 0) {
    return fromAuth;
  }

  const [scheme, token] = (socket.handshake.headers.authorization ?? '').split(' ');
  return scheme === 'Bearer' && token ? token : undefined;
}

function authError(reason: SocketAuthFailure): ExtendedError {
  const error: ExtendedError = new Error('Unauthorized');
  error.data = { reason };
  console.warn(`[socket] auth rejected: ${reason}`);
  return error;
}
