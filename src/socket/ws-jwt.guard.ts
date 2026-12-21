import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  Logger,
} from '@nestjs/common';
import { SocketAuthService } from './socket-auth.service.js';
import type { AppSocket } from './types.js';

// JWT guard for the gateway's message handlers (@SubscribeMessage).
//
// HTTP routes use JwtAuthGuard. A socket is different: it connects once and
// then sends many messages, so auth happens in two places:
//   1. on connect   -> SocketAuthService.authenticate (Socket.IO middleware),
//                      because guards do not run for the handshake
//   2. per message  -> this guard, with @UseGuards(WsJwtGuard) on the gateway
//
// Both use SocketAuthService.verify, so they check the token the same way.
@Injectable()
export class WsJwtGuard implements CanActivate {
  private readonly logger = new Logger('Socket');

  constructor(private readonly socketAuth: SocketAuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const socket = context.switchToWs().getClient<AppSocket>();
    const result = this.socketAuth.verify(socket);

    if (result.ok) return true;

    const event = context.switchToWs().getPattern();
    this.logger.warn(`blocked "${event}" from ${socket.id}: ${result.reason}`);

    // Expired: same as the expiry timer, so the client refreshes and reconnects.
    if (result.reason === 'token_expired') socket.emit('auth:expired');
    // This socket's token is no good any more, so it should not stay connected.
    socket.disconnect(true);
    return false;
  }
}
