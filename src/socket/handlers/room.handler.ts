import { joinRoomSchema } from '../../validations/chat.validation.js';
import type { AppSocket } from '../types.js';
import { validate } from '../validate.js';

export const DEFAULT_ROOM = 'general';

// Socket.IO rooms: a socket can join named groups, and
//   io.to(room).emit(...)      -> everyone in that room
//   socket.to(room).emit(...)  -> everyone in that room except this socket
export function registerRoomHandlers(socket: AppSocket): void {
  // Everyone starts in the default room.
  socket.join(DEFAULT_ROOM);
  socket.data.room = DEFAULT_ROOM;

  // Switch to another room. A room exists as soon as someone joins it,
  // so this is also how a new room is created.
  socket.on('room:join', (payload) => {
    const data = validate(socket, 'room:join', joinRoomSchema, payload);
    if (!data) return;

    // One room at a time: leave the old one first.
    socket.leave(socket.data.room);
    socket.join(data.room);
    socket.data.room = data.room;

    // Tell the client which room it is in now (the name may have been lowercased).
    socket.emit('room:changed', { room: data.room });
  });
}
