import { Logger, UseGuards } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { randomUUID } from 'node:crypto';
import { corsOptions, isAllowedOrigin } from '../common/cors.js';
import {
  joinRoomSchema,
  sendMessageSchema,
  typingSchema,
} from './dto/chat.dto.js';
import type { ChatMessage } from './events.js';
import { RoomsService } from './rooms.service.js';
import { SocketAuthService } from './socket-auth.service.js';
import type { AppServer, AppSocket } from './types.js';
import { validate } from './validate.js';
import { WsJwtGuard } from './ws-jwt.guard.js';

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
  // Same allowed origins as the REST API (CORS_ORIGIN, see common/cors.ts).
  cors: corsOptions,
  // CORS headers only stop a browser from READING a response, and a WebSocket
  // upgrade skips CORS altogether. allowRequest refuses the handshake itself,
  // for both polling and websocket, when the browser's Origin is not allowed.
  allowRequest: (req, callback) => {
    const allowed = isAllowedOrigin(req.headers.origin);
    callback(allowed ? null : 'Origin not allowed', allowed);
  },
  pingInterval: 25_000, // server ping every 25s
  pingTimeout: 40_000, // if no pong in 40s, disconnect the client
})
// Every @SubscribeMessage handler below checks the JWT first (see ws-jwt.guard.ts).
// Guards don't run for the handshake; the auth middleware in afterInit covers that.
@UseGuards(WsJwtGuard)
export class ChatGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  io: AppServer;

  private readonly logger = new Logger('Socket');

  constructor(
    private readonly socketAuth: SocketAuthService,
    private readonly rooms: RoomsService,
  ) {}

  // Runs once, after Nest has created the Socket.IO server.
  afterInit(io: AppServer): void {
    this.rooms.attach(io);

    // Every connection must carry a valid JWT (see socket-auth.service.ts).
    io.use((socket, next) => void this.socketAuth.authenticate(socket, next));

    io.engine.on(
      'connection_error',
      (err: { code: number; message: string }) => {
        this.logger.warn(`connection error ${err.code}: ${err.message}`);
      },
    );
  }

  // This function runs only when a new client connects
  // (after the auth middleware, so every connected socket has a user).
  handleConnection(socket: AppSocket): void {
    socket.data.connectedAt = Date.now();
    // Start in the default room first, so everything below can rely on socket.data.room.
    this.rooms.enterDefaultRoom(socket);
    const { user, name } = socket.data;

    // every client has a unique socket.id, for example two tabs of the same browser will have different socket.id values.
    this.logger.log(
      `connected    ${socket.id} user=${user.id} (online: ${onlineCount(this.io)})`,
    );

    // Tell the client the connection is ready and who it is.
    // The short delay lets the client register its listeners first.
    setTimeout(() => {
      socket.emit('welcome', {
        socketId: socket.id,
        user,
        online: this.rooms.onlineUsers(),
        connectedAt: new Date(socket.data.connectedAt).toISOString(),
      });
    }, 300);

    // Notify everyone else that this user is now online, but only for their first
    // socket: a second tab of someone already online is not news.
    if (this.rooms.userSocketCount(user.id) === 1) {
      socket.broadcast.emit('user:joined', {
        userId: user.id,
        name,
        online: this.rooms.onlineUsers(),
      });
    }

    // The JWT was only checked at handshake. Access tokens live 15 minutes but a
    // socket can stay open for hours, so close it when the token expires.
    // The client should then refresh its token and reconnect.
    const expiryTimer = setTimeout(
      () => {
        socket.emit('auth:expired');
        socket.disconnect(true);
      },
      Math.max(0, socket.data.tokenExpiresAt - Date.now()),
    );
    socket.once('disconnect', () => clearTimeout(expiryTimer));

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

    // Room list to everyone, member list to the room.
    this.rooms.afterConnect(socket);
  }

  // After full disconnect, give a message. This socket is already gone from the server here.
  handleDisconnect(socket: AppSocket): void {
    const { user, name } = socket.data;
    // This socket is already gone, so io.emit reaches only the others.
    // Only when their last socket closed: closing one of two tabs is not "logged out".
    if (this.rooms.userSocketCount(user.id) === 0) {
      this.io.emit('user:left', {
        userId: user.id,
        name,
        online: this.rooms.onlineUsers(),
      });
    }
    const seconds = ((Date.now() - socket.data.connectedAt) / 1000).toFixed(1);
    this.logger.log(
      `disconnected ${socket.id} user=${user.id} after ${seconds}s (online: ${onlineCount(this.io)})`,
    );

    // room:user-left to the room, then the new room list and member list.
    this.rooms.afterDisconnect(socket);
  }

  // Client asks the server to close its connection (e.g. "log out" button).
  @SubscribeMessage('leave')
  handleLeave(@ConnectedSocket() socket: AppSocket): void {
    socket.disconnect(true);
  }

  // Switch to another room. A room exists as soon as someone joins it,
  // so this is also how a new room is created.
  @SubscribeMessage('room:join')
  async handleJoinRoom(
    @ConnectedSocket() socket: AppSocket,
    @MessageBody() payload: unknown,
  ): Promise<void> {
    const data = validate(socket, 'room:join', joinRoomSchema, payload);
    if (!data) return;

    // Leaving, joining, notices and the new lists: see RoomsService.switchRoom.
    await this.rooms.switchRoom(socket, data.room);
  }

  // Emitting, depending on who should receive it:
  //   socket.emit(...)            -> only this client
  //   socket.broadcast.emit(...)  -> everyone EXCEPT this client
  //   this.io.emit(...)           -> everyone, this client included
  //   this.io.to(room).emit(...)  -> everyone in one room (see rooms.service.ts)

  // A client sends a chat message -> everyone in the sender's room (sender too) gets it.
  // The sender also receives it so it gets the server's id and timestamp.
  @SubscribeMessage('message:send')
  handleMessage(
    @ConnectedSocket() socket: AppSocket,
    @MessageBody() payload: unknown,
  ): void {
    const data = validate(socket, 'message:send', sendMessageSchema, payload);
    if (!data) return;

    const message: ChatMessage = {
      id: randomUUID(),
      text: data.text,
      userId: socket.data.user.id,
      name: socket.data.name,
      room: socket.data.room,
      sentAt: new Date().toISOString(),
    };

    this.io.to(socket.data.room).emit('message:new', message);
  }

  // "X is typing..." -> everyone else in the room. The typer doesn't need to see it.
  @SubscribeMessage('typing')
  handleTyping(
    @ConnectedSocket() socket: AppSocket,
    @MessageBody() payload: unknown,
  ): void {
    const data = validate(socket, 'typing', typingSchema, payload);
    if (!data) return;

    socket.to(socket.data.room).emit('typing', {
      userId: socket.data.user.id,
      isTyping: data.isTyping,
    });
  }
}

// Sockets currently connected to the default namespace "/" (for logs).
// Clients get RoomsService.onlineUsers() instead, where two tabs count as one person.
export function onlineCount(io: AppServer): number {
  return io.of('/').sockets.size;
}
