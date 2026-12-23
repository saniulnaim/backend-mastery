import { Injectable } from '@nestjs/common';
import type { RoomInfo, RoomMember } from './events.js';
import type { AppServer, AppSocket } from './types.js';

export const DEFAULT_ROOM = 'general';

// Always shown in the room list, even when nobody is in them.
// Any other room is listed only while someone is in it.
export const DEFAULT_ROOMS = [DEFAULT_ROOM, 'tech', 'random'];

// All the room logic: which room each socket is in, switching rooms, the room
// notices, the room list and the member lists. The gateway validates the
// payloads and calls these methods.
//
// Socket.IO rooms: a socket can join named groups, and
//   io.to(room).emit(...)      -> everyone in that room
//   socket.to(room).emit(...)  -> everyone in that room except this socket
//
// One user can have several sockets (two tabs, phone + laptop). Notices are about
// USERS, so they are sent only for a user's first socket in / last socket out.
@Injectable()
export class RoomsService {
  private io: AppServer;

  /** Called once by the gateway in afterInit, when the Socket.IO server exists. */
  attach(io: AppServer): void {
    this.io = io;
  }

  // ---- reading who is where ------------------------------------------------

  // How many sockets this user has right now, optionally only those in `room`.
  userSocketCount(userId: number, room?: string): number {
    let count = 0;
    for (const s of this.sockets()) {
      if (
        s.data.user.id === userId &&
        (room === undefined || s.data.room === room)
      )
        count++;
    }
    return count;
  }

  // How many different users are connected (two tabs of one user count once).
  onlineUsers(): number {
    const ids = new Set<number>();
    for (const s of this.sockets()) ids.add(s.data.user.id);
    return ids.size;
  }

  // Every room and how many people are in it, e.g.
  // [{ name: 'general', online: 2 }, { name: 'tech', online: 0 }, ...]
  // People, not sockets: one user with two tabs in a room counts once.
  roomList(): RoomInfo[] {
    const rooms = new Map<string, Set<number>>(
      DEFAULT_ROOMS.map((name) => [name, new Set()]),
    );

    for (const s of this.sockets()) {
      const users = rooms.get(s.data.room) ?? new Set<number>();
      users.add(s.data.user.id);
      rooms.set(s.data.room, users);
    }

    return [...rooms].map(([name, users]) => ({ name, online: users.size }));
  }

  // Who is in one room, e.g. [{ userId: 5, name: 'Alice' }, ...]
  roomMembers(room: string): RoomMember[] {
    const members = new Map<number, RoomMember>();

    for (const s of this.sockets()) {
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

  // ---- connection lifecycle ------------------------------------------------

  // First thing on connect, so everything after it can rely on socket.data.room.
  enterDefaultRoom(socket: AppSocket): void {
    socket.data.room = DEFAULT_ROOM;
    void socket.join(DEFAULT_ROOM);
  }

  // Last thing on connect: everyone gets the new counts (the new socket too),
  // its room gets the new member list.
  afterConnect(socket: AppSocket): void {
    this.sendRoomList();
    this.sendMembers(socket.data.room);
  }

  // On disconnect. This socket is already gone here, so counts and members are correct.
  afterDisconnect(socket: AppSocket): void {
    const { user, name, room } = socket.data;
    // Tell the room only if the user left it but is still online in another tab.
    // - another tab still in this room: they have not left it, no notice.
    // - no tabs at all: the gateway sends user:left ("logged out"), which
    //   already covers this room, so a "left #room" would repeat it.
    if (
      this.userSocketCount(user.id, room) === 0 &&
      this.userSocketCount(user.id) > 0
    ) {
      this.io.to(room).emit('room:user-left', { userId: user.id, name, room });
    }
    this.sendRoomList();
    this.sendMembers(room);
  }

  // ---- switching rooms -----------------------------------------------------

  // Switch to another room. A room exists as soon as someone joins it,
  // so this is also how a new room is created. `newRoom` is already validated.
  async switchRoom(socket: AppSocket, newRoom: string): Promise<void> {
    const oldRoom = socket.data.room;
    const userId = socket.data.user.id;
    const who = { userId, name: socket.data.name };

    // Already there: just confirm, no notices.
    if (newRoom === oldRoom) {
      socket.emit('room:changed', { room: newRoom });
      return;
    }

    // One room at a time: leave the old one first.
    await socket.leave(oldRoom);
    socket.data.room = newRoom;
    await socket.join(newRoom);

    // Notices are about users, not tabs: send them only when this was the user's
    // last socket in the old room / is their first socket in the new room.
    // socket.to(room) skips this socket, so only the others get the notice.
    if (this.userSocketCount(userId, oldRoom) === 0) {
      socket.to(oldRoom).emit('room:user-left', { ...who, room: oldRoom });
    }
    if (this.userSocketCount(userId, newRoom) === 1) {
      socket.to(newRoom).emit('room:user-joined', { ...who, room: newRoom });
    }

    // Tell the client which room it is in now (the name may have been lowercased).
    socket.emit('room:changed', { room: newRoom });
    this.sendRoomList();
    // Both rooms changed. This socket already left oldRoom, so it only gets newRoom's list.
    this.sendMembers(oldRoom);
    this.sendMembers(newRoom);
  }

  // ---- sending -------------------------------------------------------------

  // Counts to everyone. Called whenever someone connects, disconnects or switches rooms.
  sendRoomList(): void {
    this.io.emit('rooms:update', this.roomList());
  }

  // Names only to the people in that room, so nobody sees who is in rooms they are not in.
  sendMembers(room: string): void {
    this.io
      .to(room)
      .emit('room:members', { room, members: this.roomMembers(room) });
  }

  private sockets(): Iterable<AppSocket> {
    return this.io.of('/').sockets.values();
  }
}
