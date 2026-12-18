import { joinRoomSchema } from '../../validations/chat.validation.js';
import type { RoomInfo, RoomMember } from '../events.js';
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
  sendMembers(io, DEFAULT_ROOM);

  // This socket is already gone here, so the counts and members are correct.
  socket.on('disconnect', () => {
    sendRoomList(io);
    sendMembers(io, socket.data.room);
  });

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
    // Both rooms changed. This socket already left oldRoom, so it only gets newRoom's list.
    sendMembers(io, oldRoom);
    sendMembers(io, newRoom);
  });
}

// Every room and how many sockets are in it, e.g.
// [{ name: 'general', online: 2 }, { name: 'tech', online: 0 }, ...]
export function roomList(io: AppServer): RoomInfo[] {
  const rooms = new Map<string, number>(DEFAULT_ROOMS.map((name) => [name, 0]));

  for (const s of io.of('/').sockets.values()) {
    rooms.set(s.data.room, (rooms.get(s.data.room) ?? 0) + 1);
  }

  return [...rooms].map(([name, online]) => ({ name, online }));
}

// Who is in one room, e.g. [{ userId: 5, name: 'Alice' }, ...]
export function roomMembers(io: AppServer, room: string): RoomMember[] {
  const members = new Map<number, RoomMember>();

  for (const s of io.of('/').sockets.values()) {
    // Same user in two tabs = two sockets, but list their name once.
    if (s.data.room === room && !members.has(s.data.user.id)) {
      members.set(s.data.user.id, { userId: s.data.user.id, name: s.data.name });
    }
  }

  return [...members.values()];
}

// Counts to everyone. Called whenever someone connects, disconnects or switches rooms.
function sendRoomList(io: AppServer): void {
  io.emit('rooms:update', roomList(io));
}

// Names only to the people in that room, so nobody sees who is in rooms they are not in.
function sendMembers(io: AppServer, room: string): void {
  io.to(room).emit('room:members', { room, members: roomMembers(io, room) });
}
