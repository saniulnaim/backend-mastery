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

    const oldRoom = socket.data.room;
    const newRoom = data.room;
    const who = { userId: socket.data.user.id, name: socket.data.name };

    // Already there: just confirm, no notices.
    if (newRoom === oldRoom) {
      socket.emit('room:changed', { room: newRoom });
      return;
    }

    // One room at a time: leave the old one first.
    // socket.to(room) skips this socket, so only the others get the notice.
    socket.to(oldRoom).emit('room:user-left', { ...who, room: oldRoom });
    socket.leave(oldRoom);

    socket.join(newRoom);
    socket.data.room = newRoom;
    socket.to(newRoom).emit('room:user-joined', { ...who, room: newRoom });

    // Tell the client which room it is in now (the name may have been lowercased).
    socket.emit('room:changed', { room: newRoom });
  });
}
