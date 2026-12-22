import type { Server as HttpServer } from 'node:http';
import { Server, type DefaultEventsMap } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from './events.js';
import { registerChatHandlers } from './handlers/chat.handler.js';
import { registerConnectionHandlers } from './handlers/connection.handler.js';
import { DEFAULT_ROOM, registerRoomHandlers } from './handlers/room.handler.js';
import { socketAuth } from './middlewares/auth.js';
import type { AppServer, SocketData } from './types.js';

//   - normal HTTP requests  -> Express (routes, middlewares)
//   - /socket.io/* requests -> Socket.IO (handshake, then WebSocket upgrade)
export function createSocketServer(httpServer: HttpServer): AppServer {
  const io: AppServer = new Server<ClientToServerEvents, ServerToClientEvents, DefaultEventsMap, SocketData>(httpServer, {
    cors: {
      origin: '*',
    },
    pingInterval: 25_000, // server ping every 25s
    pingTimeout: 40_000, // if no pong in 40s, disconnect the client
  });

  // Every connection must carry a valid JWT (see middlewares/auth.ts).
  io.use(socketAuth);

  // This function runs only when a new client connects.
  io.on('connection', (socket) => {
    socket.data.room = DEFAULT_ROOM;
    socket.join(DEFAULT_ROOM);

    registerConnectionHandlers(io, socket);
    registerRoomHandlers(io, socket);
    registerChatHandlers(io, socket);
  });

  io.engine.on('connection_error', (err: { code: number; message: string }) => {
    console.warn(`[socket] connection error ${err.code}: ${err.message}`);
  });

  return io;
}
