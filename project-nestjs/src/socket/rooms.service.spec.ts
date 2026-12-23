import { Role } from '../users/entities/user.entity.js';
import { DEFAULT_ROOMS, RoomsService } from './rooms.service.js';
import type { AppServer, AppSocket } from './types.js';

// A fake Socket.IO server: just the connected sockets and spies for emits.
// The real server is covered by test/socket-*.e2e-spec.ts.
function setup(
  ...sockets: Array<[userId: number, name: string, room: string]>
) {
  const connected = new Map(
    sockets.map(([userId, name, room], i) => [
      `s${i}`,
      { data: { user: { id: userId, role: Role.CUSTOMER }, name, room } },
    ]),
  );
  const toRoom = { emit: vi.fn() };
  const io = {
    of: () => ({ sockets: connected }),
    emit: vi.fn(),
    to: vi.fn(() => toRoom),
  };

  const service = new RoomsService();
  service.attach(io as unknown as AppServer);
  return { service, io, toRoom };
}

describe('RoomsService', () => {
  it('lists the default rooms even when empty, plus custom rooms in use', () => {
    const { service } = setup(
      [1, 'Alice', 'general'],
      [2, 'Bob', 'game-night'],
    );

    expect(service.roomList()).toEqual([
      { name: 'general', online: 1 },
      { name: 'tech', online: 0 },
      { name: 'random', online: 0 },
      { name: 'game-night', online: 1 },
    ]);
    expect(DEFAULT_ROOMS).toEqual(['general', 'tech', 'random']);
  });

  it('counts users, not tabs, in the room list and in onlineUsers', () => {
    // Bob has two tabs open in general and a third in tech.
    const { service } = setup(
      [1, 'Alice', 'general'],
      [2, 'Bob', 'general'],
      [2, 'Bob', 'general'],
      [2, 'Bob', 'tech'],
    );

    const [general, tech] = service.roomList();
    expect(general).toEqual({ name: 'general', online: 2 });
    expect(tech).toEqual({ name: 'tech', online: 1 });
    expect(service.onlineUsers()).toBe(2);
  });

  it('lists each member of a room once, and only that room', () => {
    const { service } = setup(
      [1, 'Alice', 'tech'],
      [2, 'Bob', 'tech'],
      [2, 'Bob', 'tech'],
      [3, 'Carol', 'general'],
    );

    expect(service.roomMembers('tech')).toEqual([
      { userId: 1, name: 'Alice' },
      { userId: 2, name: 'Bob' },
    ]);
  });

  it('counts a user’s sockets, overall or in one room', () => {
    const { service } = setup([2, 'Bob', 'tech'], [2, 'Bob', 'general']);

    expect(service.userSocketCount(2)).toBe(2);
    expect(service.userSocketCount(2, 'tech')).toBe(1);
    expect(service.userSocketCount(2, 'random')).toBe(0);
  });

  it('sends counts to everyone but member names only to that room', () => {
    const { service, io, toRoom } = setup([1, 'Alice', 'tech']);

    service.sendRoomList();
    service.sendMembers('tech');

    expect(io.emit).toHaveBeenCalledWith('rooms:update', service.roomList());
    expect(io.to).toHaveBeenCalledWith('tech');
    expect(toRoom.emit).toHaveBeenCalledWith('room:members', {
      room: 'tech',
      members: [{ userId: 1, name: 'Alice' }],
    });
  });

  it('puts a new socket in "general"', () => {
    const { service } = setup();
    const join = vi.fn();
    const socket = { data: {}, join } as unknown as AppSocket;

    service.enterDefaultRoom(socket);

    expect(socket.data.room).toBe('general');
    expect(join).toHaveBeenCalledWith('general');
  });
});
