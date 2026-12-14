import type { Server, Socket } from 'socket.io';

export function registerConnectionHandlers(io: Server, socket: Socket): void {
  const connectedAt = Date.now();

  // every client has a unique socket.id, for example two tabs of the same browser will have different socket.id values.
  console.log(`[socket] connected    ${socket.id} (online: ${onlineCount(io)})`);

  // Tell the client the connection is ready and who it is.
  setTimeout(() => {
    socket.emit('welcome', {
      socketId: socket.id,
      online: onlineCount(io),
      connectedAt: new Date(connectedAt).toISOString(),
    });
  }, 300);

  // Client asks the server to close its connection (e.g. "log out" button).
  socket.on('leave', () => {
    socket.disconnect(true);
  });

  // Before the socket is closed, it is still present in all its rooms, 
  // so we can identify which rooms it is leaving and give a message.
  socket.on('disconnecting', (reason) => {
    const rooms = [...socket.rooms].filter((room) => room !== socket.id);
    if (rooms.length > 0) {
      console.log(`[socket] disconnecting ${socket.id} from rooms: ${rooms.join(', ')} (${reason})`);
    }
  });

  // After full disconnect, give a message
  socket.on('disconnect', (reason) => {
    const seconds = ((Date.now() - connectedAt) / 1000).toFixed(1);
    console.log(
      `[socket] disconnected ${socket.id} after ${seconds}s (${reason}) (online: ${onlineCount(io)})`,
    );
  });
}

// Sockets currently connected to the default namespace "/".
export function onlineCount(io: Server): number {
  return io.of('/').sockets.size;
}
