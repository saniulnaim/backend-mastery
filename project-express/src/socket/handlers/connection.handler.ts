import { onlineUsers, userSocketCount } from '../presence.js';
import type { AppServer, AppSocket } from '../types.js';

export function registerConnectionHandlers(io: AppServer, socket: AppSocket): void {
  const connectedAt = Date.now();
  // Set by the auth middleware, so every connected socket has a user.
  const { user, name } = socket.data;

  // every client has a unique socket.id, for example two tabs of the same browser will have different socket.id values.
  console.log(`[socket] connected    ${socket.id} user=${user.id} (online: ${onlineCount(io)})`);

  // Tell the client the connection is ready and who it is.
  setTimeout(() => {
    socket.emit('welcome', {
      socketId: socket.id,
      user,
      online: onlineUsers(io),
      connectedAt: new Date(connectedAt).toISOString(),
    });
  }, 300);

  // Notify everyone else that this user is now online, but only for their first
  // socket: a second tab of someone already online is not news.
  if (userSocketCount(io, user.id) === 1) {
    socket.broadcast.emit('user:joined', { userId: user.id, name, online: onlineUsers(io) });
  }

  // The JWT was only checked at handshake. Access tokens live 15 minutes but a
  // socket can stay open for hours, so close it when the token expires.
  // The client should then refresh its token and reconnect.
  const expiryTimer = setTimeout(() => {
    socket.emit('auth:expired');
    socket.disconnect(true);
  }, Math.max(0, socket.data.tokenExpiresAt - Date.now()));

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
    clearTimeout(expiryTimer);
    // This socket is already gone, so io.emit reaches only the others.
    // Only when their last socket closed: closing one of two tabs is not "logged out".
    if (userSocketCount(io, user.id) === 0) {
      io.emit('user:left', { userId: user.id, name, online: onlineUsers(io) });
    }
    const seconds = ((Date.now() - connectedAt) / 1000).toFixed(1);
    console.log(
      `[socket] disconnected ${socket.id} user=${user.id} after ${seconds}s (${reason}) (online: ${onlineCount(io)})`,
    );
  });
}

// Sockets currently connected to the default namespace "/" (for logs).
// Clients get onlineUsers instead, where two tabs count as one person.
export function onlineCount(io: AppServer): number {
  return io.of('/').sockets.size;
}
