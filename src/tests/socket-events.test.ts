import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';

import app from '../app';
import { signToken } from '../lib/auth.js';
import { createSocketServer } from '../socket/index.js';
import type { ChatMessage, ClientToServerEvents, ServerToClientEvents } from '../socket/events.js';
import type { AppServer } from '../socket/types.js';

// Client side uses the same contract, mirrored: it listens to
// ServerToClientEvents and emits ClientToServerEvents.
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

// Connected and welcomed, so its handlers are registered on the server.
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

describe('socket events', () => {
  it('io.to(room).emit: a message reaches everyone in the room, sender included', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);

    const toAlice = next(alice, 'message:new');
    const toBob = next(bob, 'message:new');
    alice.emit('message:send', { text: '  hello  ' });

    const [a, b] = (await Promise.all([toAlice, toBob])) as [ChatMessage, ChatMessage];
    expect(a).toEqual(b);
    expect(a.text).toBe('hello'); // trimmed by validation
    expect(a.userId).toBe(1); // from the JWT, not from the client
    expect(a.room).toBe('general'); // everyone starts in the default room
    expect(a.name).toEqual(expect.any(String)); // sender's name, loaded at handshake
    expect(a.id).toEqual(expect.any(String));
  });

  it('socket.to(room).emit: typing reaches others in the room but not the sender', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);

    const toBob = next(bob, 'typing');
    const echoedToAlice = arrives(alice, 'typing');
    alice.emit('typing', { isTyping: true });

    expect(await toBob).toEqual({ userId: 1, isTyping: true });
    expect(await echoedToAlice).toBe(false);
  });

  it('socket.emit: an invalid payload returns chat:error to the sender only', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);

    const error = next(alice, 'chat:error');
    const bobGotMessage = arrives(bob, 'message:new');
    alice.emit('message:send', { text: '   ' });

    expect(await error).toEqual({ event: 'message:send', message: 'Message cannot be empty' });
    expect(await bobGotMessage).toBe(false);
  });

  it('rejects payloads that break the contract at runtime', async () => {
    const alice = await newClient(1);

    // A real client is not bound by our TypeScript types.
    const raw = alice as unknown as { emit: (event: string, payload: unknown) => void };
    const error = next(alice, 'chat:error');
    raw.emit('typing', { isTyping: 'yes' });

    expect((await error).event).toBe('typing');
  });
});
