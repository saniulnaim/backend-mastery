import { Injectable, Logger } from '@nestjs/common';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import type { ExtendedError } from 'socket.io';
import type { Repository } from 'typeorm';
import { Role, User } from '../users/entities/user.entity.js';
import type { AppSocket } from './types.js';

export type SocketAuthFailure =
  'missing_token' | 'invalid_token' | 'token_expired';

interface JwtPayload {
  sub?: string;
  role: Role;
  exp: number; // seconds since epoch
}

// Express: io.use(socketAuth) middleware.
// Nest:    the same middleware, as a provider so it can use JwtService and
//          the User repository. The gateway registers it in afterInit().
@Injectable()
export class SocketAuthService {
  private readonly logger = new Logger('Socket');

  constructor(
    private readonly jwt: JwtService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async authenticate(
    socket: AppSocket,
    next: (err?: ExtendedError) => void,
  ): Promise<void> {
    const token = readToken(socket);

    if (!token) {
      return next(this.authError('missing_token'));
    }

    let payload: JwtPayload;
    try {
      payload = this.jwt.verify<JwtPayload>(token, { algorithms: ['HS256'] });
      if (!payload.sub) throw new Error('Malformed token');
    } catch (err) {
      // Expired gets its own reason so the client knows to refresh and retry.
      const reason =
        err instanceof TokenExpiredError ? 'token_expired' : 'invalid_token';
      return next(this.authError(reason));
    }

    socket.data.user = { id: Number(payload.sub), role: payload.role };
    socket.data.tokenExpiresAt = payload.exp * 1000;

    // The JWT has no name, so read it once here for "Alice joined" notifications.
    const { id } = socket.data.user;
    try {
      const user = await this.users.findOne({
        where: { id },
        select: { name: true },
      });
      socket.data.name = user?.name ?? `User #${id}`;
    } catch {
      socket.data.name = `User #${id}`;
    }

    next();
  }

  private authError(reason: SocketAuthFailure): ExtendedError {
    const error: ExtendedError = new Error('Unauthorized');
    error.data = { reason };
    this.logger.warn(`auth rejected: ${reason}`);
    return error;
  }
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

  const [scheme, token] = (socket.handshake.headers.authorization ?? '').split(
    ' ',
  );
  return scheme === 'Bearer' && token ? token : undefined;
}
