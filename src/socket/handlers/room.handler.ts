import { joinRoomSchema } from '../../validations/chat.validation.js';
import type { RoomInfo } from '../events.js';
import type { AppServer, AppSocket } from '../types.js';
import { validate } from '../validate.js';

export const DEFAULT_ROOM = 'general';

// Always shown in the room list, even when nobody is in them.
// Any other room is listed only while someone is in it.
export const DEFAULT_ROOMS = [DEFAULT_ROOM, 'tech', 'random'];

// Socket.IO rooms: a socket can join named groups, and
//   io.to(room).emit(...)      -> everyone in that room
//   socket.to(room).emit(...)  -> everyone in that room except this socket
export function registerRoomHandlers(io: AppServer, socket: AppSocket): void {
  // Everyone starts in the default room.
  socket.join(DEFAULT_ROOM);
  socket.data.room = DEFAULT_ROOM;
  sendRoomList(io); // the new socket gets the list too

  // This socket is already gone here, so the counts are correct.
  socket.on('disconnect', () => sendRoomList(io));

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
    sendRoomList(io);
  });
}

// Every room, how many sockets are in it and who they are, e.g.
// [{ name: 'general', online: 2, members: [{ userId: 5, name: 'Alice' }, ...] }, ...]
export function roomList(io: AppServer): RoomInfo[] {
  const empty = (name: string): RoomInfo => ({ name, online: 0, members: [] });
  const rooms = new Map<string, RoomInfo>(DEFAULT_ROOMS.map((name) => [name, empty(name)]));

  for (const s of io.of('/').sockets.values()) {
    const room = rooms.get(s.data.room) ?? empty(s.data.room);
    room.online++;

    // Same user in two tabs = two sockets, but list their name once.
    const { id } = s.data.user;
    if (!room.members.some((m) => m.userId === id)) {
      room.members.push({ userId: id, name: s.data.name });
    }

    rooms.set(room.name, room);
  }

  return [...rooms.values()];
}

// Send the current list to everyone. Called whenever someone connects,
// disconnects or switches rooms.
function sendRoomList(io: AppServer): void {
  io.emit('rooms:update', roomList(io));
}
