import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import jwt from 'jsonwebtoken';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { io as connect, type ManagerOptions, type Socket as ClientSocket, type SocketOptions } from 'socket.io-client';

import app from '../app';
import { signToken } from '../lib/auth.js';
import { createSocketServer } from '../socket/index.js';
import type { AppServer } from '../socket/types.js';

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

function newClient(options: Partial<ManagerOptions & SocketOptions> = {}): ClientSocket {
  // reconnection off: a rejected client should fail once, not keep retrying.
  const client = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false, ...options });
  clients.push(client);
  return client;
}

type ConnectError = Error & { data?: { reason: string } };

function connectError(client: ClientSocket): Promise<ConnectError> {
  return new Promise((resolve) => client.once('connect_error', resolve));
}

function once<T>(client: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve) => client.once(event, resolve));
}

// Same shape as signToken, but with a chosen lifetime (in seconds).
function tokenExpiringIn(seconds: number): string {
  return jwt.sign({ role: 'CUSTOMER' }, process.env.JWT_SECRET as string, {
    algorithm: 'HS256',
    subject: '7',
    expiresIn: seconds,
  });
}

describe('socket JWT authentication', () => {
  it('rejects a connection without a token', async () => {
    const err = await connectError(newClient());

    expect(err.message).toBe('Unauthorized');
    expect(err.data?.reason).toBe('missing_token');
  });

  it('rejects a token signed with the wrong secret', async () => {
    const forged = jwt.sign({ role: 'ADMIN' }, 'not-the-secret', { subject: '1' });
    const err = await connectError(newClient({ auth: { token: forged } }));

    expect(err.data?.reason).toBe('invalid_token');
  });

  it('rejects an expired token with its own reason', async () => {
    const err = await connectError(newClient({ auth: { token: tokenExpiringIn(-10) } }));

    expect(err.data?.reason).toBe('token_expired');
  });

  it('accepts a token in auth and exposes the user on welcome', async () => {
    const token = signToken({ id: 42, role: 'ADMIN' });
    const welcome = await once<{ user: { id: number; role: string } }>(
      newClient({ auth: { token } }),
      'welcome',
    );

    expect(welcome.user).toEqual({ id: 42, role: 'ADMIN' });
  });

  it('accepts a token in the Authorization header', async () => {
    const token = signToken({ id: 5, role: 'CUSTOMER' });
    const welcome = await once<{ user: { id: number } }>(
      newClient({ extraHeaders: { Authorization: `Bearer ${token}` } }),
      'welcome',
    );

    expect(welcome.user.id).toBe(5);
  });

  it('disconnects the socket when its token expires', async () => {
    // 2s, not 1s: exp is rounded down to whole seconds, so "1s" can mean a few ms
    // and the token would expire before the delayed welcome event arrives.
    const client = newClient({ auth: { token: tokenExpiringIn(2) } });
    await once(client, 'welcome');

    const expired = once(client, 'auth:expired');
    const reason = once<string>(client, 'disconnect');

    await expired;
    expect(await reason).toBe('io server disconnect');
  }, 5000);
});
