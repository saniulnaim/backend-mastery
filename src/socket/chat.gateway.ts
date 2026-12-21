import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { AppServer, AppSocket } from './types.js';

// Express: createSocketServer(httpServer) + io.on('connection', ...) + socket.on(...)
// Nest:    one gateway class. Nest creates the Socket.IO server on the same
//          HTTP server as the REST API, so:
//   - normal HTTP requests  -> controllers
//   - /socket.io/* requests -> this gateway (handshake, then WebSocket upgrade)
//
//   handleConnection(socket)       = io.on('connection', ...)
//   handleDisconnect(socket)       = socket.on('disconnect', ...)
//   @SubscribeMessage('event')     = socket.on('event', ...)
@WebSocketGateway({
  cors: {
    origin: '*',
  },
  pingInterval: 25_000, // server ping every 25s
  pingTimeout: 40_000, // if no pong in 40s, disconnect the client
})
export class ChatGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  io: AppServer;

  private readonly logger = new Logger('Socket');

  // Runs once, after Nest has created the Socket.IO server.
  afterInit(io: AppServer): void {
    io.engine.on(
      'connection_error',
      (err: { code: number; message: string }) => {
        this.logger.warn(`connection error ${err.code}: ${err.message}`);
      },
    );
  }

  // This function runs only when a new client connects.
  handleConnection(socket: AppSocket): void {
    socket.data.connectedAt = Date.now();

    // every client has a unique socket.id, for example two tabs of the same browser will have different socket.id values.
    this.logger.log(
      `connected    ${socket.id} (online: ${onlineCount(this.io)})`,
    );

    // Tell the client the connection is ready.
    // The short delay lets the client register its listeners first.
    setTimeout(() => {
      socket.emit('welcome', {
        socketId: socket.id,
        online: onlineCount(this.io),
        connectedAt: new Date(socket.data.connectedAt).toISOString(),
      });
    }, 300);

    // Before the socket is closed, it is still present in all its rooms,
    // so we can identify which rooms it is leaving and give a message.
    socket.on('disconnecting', (reason) => {
      const rooms = [...socket.rooms].filter((room) => room !== socket.id);
      if (rooms.length > 0) {
        this.logger.log(
          `disconnecting ${socket.id} from rooms: ${rooms.join(', ')} (${reason})`,
        );
      }
    });
  }

  // After full disconnect, give a message. This socket is already gone from the server here.
  handleDisconnect(socket: AppSocket): void {
    const seconds = ((Date.now() - socket.data.connectedAt) / 1000).toFixed(1);
    this.logger.log(
      `disconnected ${socket.id} after ${seconds}s (online: ${onlineCount(this.io)})`,
    );
  }

  // Client asks the server to close its connection (e.g. "log out" button).
  @SubscribeMessage('leave')
  handleLeave(@ConnectedSocket() socket: AppSocket): void {
    socket.disconnect(true);
  }
}

// Sockets currently connected to the default namespace "/".
export function onlineCount(io: AppServer): number {
  return io.of('/').sockets.size;
}
