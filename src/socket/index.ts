import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';

//   - normal HTTP requests  -> Express (routes, middlewares)
//   - /socket.io/* requests -> Socket.IO (handshake, then WebSocket upgrade)
export function createSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: '*',
    },
  });

  // This function runs only when a new client connects.
  io.on('connection', (socket) => {
    // every client has a unique socket.id, for example two tabs of the same browser will have different socket.id values.
    console.log(`Socket connected: ${socket.id}`);

    socket.on('disconnect', (reason) => {
      console.log(`Socket disconnected: ${socket.id} (${reason})`);
    });
  });

  return io;
}
