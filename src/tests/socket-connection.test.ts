import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AppServer } from '../socket/types.js';
import { io as connect, type Socket as ClientSocket } from 'socket.io-client';

import app from '../app';
import { signToken } from '../lib/auth.js';
import { createSocketServer } from '../socket/index.js';
import { onlineCount } from '../socket/handlers/connection.handler.js';

type Welcome = { socketId: string; online: number; connectedAt: string };

let httpServer: HttpServer;
let io: AppServer;
let url: string;
const clients: ClientSocket[] = [];

// Real server on a random free port (0), same wiring as server.ts.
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

function newClient(): ClientSocket {
  // Sockets require a JWT now (see socket-auth.test.ts for the rejections).
  const token = signToken({ id: 1, role: 'CUSTOMER' });
  const client = connect(url, { transports: ['websocket'], forceNew: true, auth: { token } });
  clients.push(client);
  return client;
}

function once<T>(client: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve) => client.once(event, resolve));
}

// The server sees a disconnect a moment after the client does.
async function waitFor(check: () => boolean): Promise<void> {
  for (let i = 0; i < 50 && !check(); i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('socket connection lifecycle', () => {
  it('connects and receives a welcome event with its socket id', async () => {
    const client = newClient();
    const welcome = await once<Welcome>(client, 'welcome');

    expect(client.connected).toBe(true);
    expect(welcome.socketId).toBe(client.id);
    expect(welcome.online).toBe(1);
  });

  it('counts online sockets and updates the count after a disconnect', async () => {
    const a = newClient();
    await once(a, 'welcome');
    const b = newClient();
    const welcomeB = await once<Welcome>(b, 'welcome');

    expect(welcomeB.online).toBe(2);

    a.disconnect();
    await waitFor(() => onlineCount(io) === 1);
    expect(onlineCount(io)).toBe(1);
  });

  it('lets the server close the connection when the client sends "leave"', async () => {
    const client = newClient();
    await once(client, 'welcome');

    const reason = once<string>(client, 'disconnect');
    client.emit('leave');

    expect(await reason).toBe('io server disconnect');
    expect(client.connected).toBe(false);
  });

  it('tells the others when a user joins and when they leave', async () => {
    const a = newClient();
    await once(a, 'welcome');

    const joined = once<{ userId: number; name: string; online: number }>(a, 'user:joined');
    const b = newClient();
    expect(await joined).toMatchObject({ userId: 1, online: 2 });
    expect(typeof (await joined).name).toBe('string');

    const left = once<{ userId: number; online: number }>(a, 'user:left');
    b.disconnect();
    expect(await left).toMatchObject({ userId: 1, online: 1 });
  });

  it('keeps serving plain HTTP on the same port', async () => {
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(200);
  });
});
