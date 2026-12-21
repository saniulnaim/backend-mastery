import type { RoomInfo, RoomMember } from './events.js';
import type { AppServer } from './types.js';

export const DEFAULT_ROOM = 'general';

// Always shown in the room list, even when nobody is in them.
// Any other room is listed only while someone is in it.
export const DEFAULT_ROOMS = [DEFAULT_ROOM, 'tech', 'random'];

// Socket.IO rooms: a socket can join named groups, and
//   io.to(room).emit(...)      -> everyone in that room
//   socket.to(room).emit(...)  -> everyone in that room except this socket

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
      members.set(s.data.user.id, {
        userId: s.data.user.id,
        name: s.data.name,
      });
    }
  }

  return [...members.values()];
}

// Counts to everyone. Called whenever someone connects, disconnects or switches rooms.
export function sendRoomList(io: AppServer): void {
  io.emit('rooms:update', roomList(io));
}

// Names only to the people in that room, so nobody sees who is in rooms they are not in.
export function sendMembers(io: AppServer, room: string): void {
  io.to(room).emit('room:members', { room, members: roomMembers(io, room) });
}
