import { joinRoomSchema } from '../../validations/chat.validation.js';
import type { RoomInfo, RoomMember } from '../events.js';
import { userSocketCount } from '../presence.js';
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
  // The socket is already in its starting room (joined in socket/index.ts on connect).
  sendRoomList(io); // the new socket gets the list too
  sendMembers(io, socket.data.room);

  const who = () => ({ userId: socket.data.user.id, name: socket.data.name });

  // This socket is already gone here, so the counts and members are correct.
  socket.on('disconnect', () => {
    const room = socket.data.room;
    const userId = socket.data.user.id;
    // Tell the room only if the user left it but is still online in another tab.
    // - another tab still in this room: they have not left it, no notice.
    // - no tabs at all: the connection handler sends user:left ("logged out"),
    //   which already covers this room, so a "left #room" would repeat it.
    if (userSocketCount(io, userId, room) === 0 && userSocketCount(io, userId) > 0) {
      io.to(room).emit('room:user-left', { ...who(), room });
    }
    sendRoomList(io);
    sendMembers(io, room);
  });

  // Switch to another room. A room exists as soon as someone joins it,
  // so this is also how a new room is created.
  socket.on('room:join', (payload) => {
    const data = validate(socket, 'room:join', joinRoomSchema, payload);
    if (!data) return;

    const oldRoom = socket.data.room;
    const newRoom = data.room;
    const userId = socket.data.user.id;

    // Already there: just confirm, no notices.
    if (newRoom === oldRoom) {
      socket.emit('room:changed', { room: newRoom });
      return;
    }

    // One room at a time: leave the old one first.
    socket.leave(oldRoom);
    socket.data.room = newRoom;
    socket.join(newRoom);

    // Notices are about users, not tabs: send them only when this was the user's
    // last socket in the old room / is their first socket in the new room.
    // socket.to(room) skips this socket, so only the others get the notice.
    if (userSocketCount(io, userId, oldRoom) === 0) {
      socket.to(oldRoom).emit('room:user-left', { ...who(), room: oldRoom });
    }
    if (userSocketCount(io, userId, newRoom) === 1) {
      socket.to(newRoom).emit('room:user-joined', { ...who(), room: newRoom });
    }

    // Tell the client which room it is in now (the name may have been lowercased).
    socket.emit('room:changed', { room: newRoom });
    sendRoomList(io);
    // Both rooms changed. This socket already left oldRoom, so it only gets newRoom's list.
    sendMembers(io, oldRoom);
    sendMembers(io, newRoom);
  });
}

// Every room and how many people are in it, e.g.
// [{ name: 'general', online: 2 }, { name: 'tech', online: 0 }, ...]
// People, not sockets: one user with two tabs in a room counts once.
export function roomList(io: AppServer): RoomInfo[] {
  const rooms = new Map<string, Set<number>>(DEFAULT_ROOMS.map((name) => [name, new Set()]));

  for (const s of io.of('/').sockets.values()) {
    const users = rooms.get(s.data.room) ?? new Set<number>();
    users.add(s.data.user.id);
    rooms.set(s.data.room, users);
  }

  return [...rooms].map(([name, users]) => ({ name, online: users.size }));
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
