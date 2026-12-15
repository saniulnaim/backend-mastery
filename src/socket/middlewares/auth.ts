import jwt from 'jsonwebtoken';
import type { ExtendedError } from 'socket.io';

import { verifyToken } from '../../lib/auth.js';
import type { AppSocket } from '../types.js';

export type SocketAuthFailure = 'missing_token' | 'invalid_token' | 'token_expired';

export function socketAuth(socket: AppSocket, next: (err?: ExtendedError) => void): void {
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
