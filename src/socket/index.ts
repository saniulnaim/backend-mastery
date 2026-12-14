import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';

// Socket.IO setup.
//
// Express itself does not own a network socket: app.listen() secretly calls
// http.createServer(app). Socket.IO needs that same http.Server so both can
// share one port:
//   - normal HTTP requests  -> Express (routes, middlewares)
//   - /socket.io/* requests -> Socket.IO (handshake, then WebSocket upgrade)
//
// So server.ts creates the http.Server explicitly and passes it here.
export function createSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      // Same open policy as the cors() middleware in app.ts.
      // Tighten this to the frontend URL in production.
      origin: '*',
    },
  });

  io.on('connection', (socket) => {
    console.log(`Socket connected: ${socket.id}`);

    socket.on('disconnect', (reason) => {
      console.log(`Socket disconnected: ${socket.id} (${reason})`);
    });
  });

  return io;
}
