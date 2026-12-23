import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';

import app from '../app';
import { signToken } from '../lib/auth.js';
import { createSocketServer } from '../socket/index.js';
import type {
  ChatMessage,
  ClientToServerEvents,
  RoomInfo,
  RoomMembers,
  ServerToClientEvents,
} from '../socket/events.js';
import type { AppServer } from '../socket/types.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let httpServer: HttpServer;
let io: AppServer;
let url: string;
const clients: ClientSocket[] = [];

beforeAll(async () => {
  httpServer = createServer(app);
  io = createSocketServer(httpServer);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});

afterEach(() => {
  for (const client of clients.splice(0)) client.disconnect();
});

afterAll(async () => {
  await new Promise<void>((resolve) => io.close(() => resolve()));
});

async function newClient(userId: number): Promise<ClientSocket> {
  const token = signToken({ id: userId, role: 'CUSTOMER' });
  const client: ClientSocket = connect(url, { transports: ['websocket'], forceNew: true, auth: { token } });
  clients.push(client);
  await new Promise((resolve) => client.once('welcome', resolve));
  return client;
}

function next<E extends keyof ServerToClientEvents>(
  client: ClientSocket,
  event: E,
): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve) => {
    client.once(event, ((payload: Parameters<ServerToClientEvents[E]>[0]) => resolve(payload)) as never);
  });
}

// Resolves true if `event` arrives within `ms`, false otherwise.
function arrives(client: ClientSocket, event: keyof ServerToClientEvents, ms = 150): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    client.once(event, () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

// Waits for a rooms:update whose list passes `check`. Earlier updates are skipped.
function roomsUntil(client: ClientSocket, check: (rooms: RoomInfo[]) => boolean): Promise<RoomInfo[]> {
  return new Promise((resolve) => {
    const listener = (rooms: RoomInfo[]) => {
      if (!check(rooms)) return;
      client.off('rooms:update', listener);
      resolve(rooms);
    };
    client.on('rooms:update', listener);
  });
}

const count = (rooms: RoomInfo[], name: string) => rooms.find((r) => r.name === name)?.online;

// Waits for a room:members whose payload passes `check`.
function membersUntil(client: ClientSocket, check: (p: RoomMembers) => boolean): Promise<RoomMembers> {
  return new Promise((resolve) => {
    const listener = (p: RoomMembers) => {
      if (!check(p)) return;
      client.off('room:members', listener);
      resolve(p);
    };
    client.on('room:members', listener);
  });
}

const ids = (p: RoomMembers) => p.members.map((m) => m.userId).sort();

async function joinRoom(client: ClientSocket, room: string): Promise<string> {
  const changed = next(client, 'room:changed');
  client.emit('room:join', { room });
  return (await changed).room;
}

describe('socket rooms', () => {
  it('a new socket is in "general" as soon as it connects', async () => {
    const token = signToken({ id: 1, role: 'CUSTOMER' });
    const alice: ClientSocket = connect(url, { transports: ['websocket'], forceNew: true, auth: { token } });
    clients.push(alice);

    // Sent from the connection handlers, so the room must already be set by then.
    const first = await next(alice, 'room:members');
    expect(first.room).toBe('general');
    expect(ids(first)).toEqual([1]);
  });

  it('room:join moves the socket and confirms the (lowercased) room name', async () => {
    const alice = await newClient(1);

    expect(await joinRoom(alice, '  Tech ')).toBe('tech');
  });

  it('a message only reaches people in the same room', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2); // stays in "general"
    const carol = await newClient(3);
    await joinRoom(alice, 'tech');
    await joinRoom(carol, 'tech');

    const toCarol = next(carol, 'message:new');
    const toBob = arrives(bob, 'message:new');
    alice.emit('message:send', { text: 'hi tech' });

    expect(((await toCarol) as ChatMessage).room).toBe('tech');
    expect(await toBob).toBe(false);
  });

  it('leaves the old room when joining a new one', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2); // stays in "general"
    await joinRoom(alice, 'tech');

    // Alice is no longer in "general", so Bob's message must not reach her.
    const toAlice = arrives(alice, 'message:new');
    bob.emit('message:send', { text: 'anyone in general?' });

    expect(await toAlice).toBe(false);
  });

  it('tells the old room "left" and the new room "joined" when someone switches', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2); // stays in "general"
    const carol = await newClient(3);
    await joinRoom(carol, 'tech');

    const toBob = next(bob, 'room:user-left');
    const toCarol = next(carol, 'room:user-joined');
    const echoedToAlice = arrives(alice, 'room:user-joined');
    await joinRoom(alice, 'tech');

    expect(await toBob).toMatchObject({ userId: 1, room: 'general' });
    expect(await toCarol).toMatchObject({ userId: 1, room: 'tech' });
    expect(await echoedToAlice).toBe(false); // the one who switched gets room:changed instead
  });

  it('sends only "logged out" when someone closes their last tab', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);
    await joinRoom(alice, 'tech');
    await joinRoom(bob, 'tech');

    // Bob is gone entirely: user:left already says so, a room notice would repeat it.
    const loggedOut = next(alice, 'user:left');
    const leftRoom = arrives(alice, 'room:user-left');
    bob.disconnect();

    expect(await loggedOut).toMatchObject({ userId: 2 });
    expect(await leftRoom).toBe(false);
  });

  it('tells the room "left" when a tab closes but the user is still online elsewhere', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);
    await newClient(2); // Bob's second tab, stays in "general"
    await joinRoom(alice, 'tech');
    await joinRoom(bob, 'tech');

    // Bob left tech but is still online, so this is a room notice, not "logged out".
    const leftRoom = next(alice, 'room:user-left');
    const loggedOut = arrives(alice, 'user:left');
    bob.disconnect();

    expect(await leftRoom).toMatchObject({ userId: 2, room: 'tech' });
    expect(await loggedOut).toBe(false);
  });

  it('a second tab joining or leaving a room sends no duplicate notice', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);
    const bobSecondTab = await newClient(2);
    await joinRoom(alice, 'tech');

    // First tab of Bob enters tech: Alice is told once.
    const firstJoin = next(alice, 'room:user-joined');
    await joinRoom(bob, 'tech');
    expect(await firstJoin).toMatchObject({ userId: 2, room: 'tech' });

    // Second tab follows: Bob is already in tech, so no new notice.
    const secondJoin = arrives(alice, 'room:user-joined');
    await joinRoom(bobSecondTab, 'tech');
    expect(await secondJoin).toBe(false);

    // One tab goes away (switch or disconnect): Bob is still in tech, so no "left".
    const earlyLeft = arrives(alice, 'room:user-left');
    await joinRoom(bob, 'random');
    expect(await earlyLeft).toBe(false);

    // Last tab goes: now Bob left.
    const lastLeft = next(alice, 'room:user-left');
    bobSecondTab.disconnect();
    expect(await lastLeft).toMatchObject({ userId: 2, room: 'tech' });
  });

  it('sends no notices when joining the room you are already in', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);

    const toBob = arrives(bob, 'room:user-joined');
    await joinRoom(alice, 'general');

    expect(await toBob).toBe(false);
  });

  it('rooms:update lists the default rooms with live counts', async () => {
    const alice = await newClient(1);

    const afterBob = roomsUntil(alice, (rooms) => count(rooms, 'general') === 2);
    const bob = await newClient(2);
    const rooms = await afterBob;
    expect(rooms.map((r) => r.name)).toEqual(['general', 'tech', 'random']);
    expect(count(rooms, 'tech')).toBe(0); // listed even when empty

    const afterSwitch = roomsUntil(alice, (r) => count(r, 'tech') === 1);
    await joinRoom(bob, 'tech');
    expect(count(await afterSwitch, 'general')).toBe(1);
  });

  it('rooms:update counts people, not tabs', async () => {
    const alice = await newClient(1);

    // Bob opens two tabs in "general": still one person there besides Alice.
    const bobArrived = roomsUntil(alice, (r) => count(r, 'general') === 2);
    await newClient(2);
    await bobArrived;
    const secondTab = roomsUntil(alice, () => true);
    const bobSecondTab = await newClient(2);
    expect(count(await secondTab, 'general')).toBe(2);

    // That second tab moves to tech: Bob is now counted in both rooms, once each.
    const afterSwitch = roomsUntil(alice, (r) => count(r, 'tech') === 1);
    await joinRoom(bobSecondTab, 'tech');
    expect(count(await afterSwitch, 'general')).toBe(2);
  });

  it('rooms:update has only counts, no member names', async () => {
    const alice = await newClient(1);

    const rooms = roomsUntil(alice, (r) => count(r, 'general') === 2);
    await newClient(2);

    for (const room of await rooms) expect(Object.keys(room).sort()).toEqual(['name', 'online']);
  });

  it('room:members lists who is in the room, each user once', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);
    const bobSecondTab = await newClient(2);

    await joinRoom(alice, 'tech');
    await joinRoom(bob, 'tech');
    // The first "tech" list the second tab gets is sent after it joined: 3 sockets, 2 users.
    const ready = membersUntil(bobSecondTab, (p) => p.room === 'tech');
    await joinRoom(bobSecondTab, 'tech');

    const tech = await ready;
    expect(ids(tech)).toEqual([1, 2]);
    expect(tech.members.filter((m) => m.userId === 2)).toHaveLength(1); // two tabs, listed once
  });

  it('room:members goes only to the people in that room', async () => {
    const alice = await newClient(1); // stays in "general"
    const bob = await newClient(2);

    const leak = membersUntil(alice, (p) => p.room === 'tech');
    const toAlice = Promise.race([leak.then(() => true), new Promise((r) => setTimeout(() => r(false), 150))]);
    const toBob = membersUntil(bob, (p) => p.room === 'tech');
    await joinRoom(bob, 'tech');

    expect(ids(await toBob)).toEqual([2]);
    expect(await toAlice).toBe(false);
  });

  it('updates the old room members when someone switches or disconnects', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);
    const carol = await newClient(3);

    const afterSwitch = membersUntil(alice, (p) => p.room === 'general' && !ids(p).includes(2));
    await joinRoom(bob, 'tech');
    expect(ids(await afterSwitch)).toEqual([1, 3]);

    const afterDisconnect = membersUntil(alice, (p) => p.room === 'general' && !ids(p).includes(3));
    carol.disconnect();
    expect(ids(await afterDisconnect)).toEqual([1]);
  });

  it('lists a custom room only while someone is in it', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);

    const created = roomsUntil(alice, (r) => count(r, 'game-night') === 1);
    await joinRoom(bob, 'game-night');
    await created;

    const gone = roomsUntil(alice, (r) => count(r, 'game-night') === undefined);
    bob.disconnect();
    await gone;
  });

  it('rejects an invalid room name with chat:error', async () => {
    const alice = await newClient(1);

    const error = next(alice, 'chat:error');
    alice.emit('room:join', { room: 'no spaces!' });

    expect((await error).event).toBe('room:join');
  });
});
