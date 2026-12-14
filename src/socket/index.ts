import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { registerConnectionHandlers } from './handlers/connection.handler.js';

//   - normal HTTP requests  -> Express (routes, middlewares)
//   - /socket.io/* requests -> Socket.IO (handshake, then WebSocket upgrade)
export function createSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: '*',
    },
    pingInterval: 25_000, // server ping every 25s
    pingTimeout: 40_000, // if no pong in 40s, disconnect the client
  });

  // This function runs only when a new client connects.
  io.on('connection', (socket) => {
    registerConnectionHandlers(io, socket);
  });

  io.engine.on('connection_error', (err: { code: number; message: string }) => {
    console.warn(`[socket] connection error ${err.code}: ${err.message}`);
  });

  return io;
}
