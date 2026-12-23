import type { Server as HttpServer } from 'node:http';
import { Server, type DefaultEventsMap } from 'socket.io';
import { corsOptions, isAllowedOrigin } from '../lib/cors.js';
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
    // Same allowed origins as the REST API (CORS_ORIGIN, see lib/cors.ts).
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
