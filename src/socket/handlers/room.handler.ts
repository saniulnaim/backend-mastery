import type { AppSocket } from '../types.js';

export const DEFAULT_ROOM = 'general';

// Socket.IO rooms: a socket can join named groups, and
//   io.to(room).emit(...)      -> everyone in that room
//   socket.to(room).emit(...)  -> everyone in that room except this socket
export function registerRoomHandlers(socket: AppSocket): void {
  // Everyone starts in the default room.
  socket.join(DEFAULT_ROOM);
  socket.data.room = DEFAULT_ROOM;
}
