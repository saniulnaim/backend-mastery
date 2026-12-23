import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';

import app from '../app';
import { signToken } from '../lib/auth.js';
import { DEFAULT_CORS_ORIGIN } from '../lib/cors.js';
import { createSocketServer } from '../socket/index.js';
import type { AppServer } from '../socket/types.js';

const ALLOWED = DEFAULT_CORS_ORIGIN; // http://localhost:4200
const BLOCKED = 'https://evil.example.com';

let httpServer: HttpServer;
let io: AppServer;
let url: string;
const clients: Socket[] = [];

beforeAll(async () => {
  httpServer = createServer(app);
  io = createSocketServer(httpServer);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});

afterEach(() => {
  delete process.env.CORS_ORIGIN;
  for (const client of clients.splice(0)) client.disconnect();
});

afterAll(async () => {
  await new Promise<void>((resolve) => io.close(() => resolve()));
});

// A client that sends `origin` like a browser page on that origin would.
function connectFrom(origin: string | undefined, transport: 'websocket' | 'polling'): Socket {
  const client = connect(url, {
    transports: [transport],
    forceNew: true,
    reconnection: false, // a rejected client should fail once, not keep retrying
    auth: { token: signToken({ id: 1, role: 'CUSTOMER' }) },
    ...(origin ? { extraHeaders: { Origin: origin } } : {}),
  });
  clients.push(client);
  return client;
}

// Resolves 'connected' or 'rejected', whichever happens first.
function outcome(client: Socket): Promise<'connected' | 'rejected'> {
  return new Promise((resolve) => {
    client.once('connect', () => resolve('connected'));
    client.once('connect_error', () => resolve('rejected'));
  });
}

const allowOriginHeader = async (origin: string) =>
  (await request(app).get('/health').set('Origin', origin)).headers['access-control-allow-origin'];

describe('CORS on the REST API', () => {
  it('sends Access-Control-Allow-Origin to an allowed origin', async () => {
    expect(await allowOriginHeader(ALLOWED)).toBe(ALLOWED);
  });

  it('sends no Access-Control-Allow-Origin to any other origin', async () => {
    expect(await allowOriginHeader(BLOCKED)).toBeUndefined();
  });

  it('answers the preflight for /auth/login only for an allowed origin', async () => {
    const preflight = async (origin: string) =>
      (
        await request(app)
          .options('/auth/login')
          .set('Origin', origin)
          .set('Access-Control-Request-Method', 'POST')
          .set('Access-Control-Request-Headers', 'content-type')
      ).headers['access-control-allow-origin'];

    expect(await preflight(ALLOWED)).toBe(ALLOWED);
    expect(await preflight(BLOCKED)).toBeUndefined();
  });

  it('reads a comma-separated list from CORS_ORIGIN', async () => {
    process.env.CORS_ORIGIN = 'http://a.test, http://b.test';

    expect(await allowOriginHeader('http://a.test')).toBe('http://a.test');
    expect(await allowOriginHeader('http://b.test')).toBe('http://b.test');
    // the default no longer applies once CORS_ORIGIN is set
    expect(await allowOriginHeader(ALLOWED)).toBeUndefined();
  });
});

describe('allowed origins on the socket server', () => {
  for (const transport of ['websocket', 'polling'] as const) {
    it(`accepts an allowed origin (${transport})`, async () => {
      expect(await outcome(connectFrom(ALLOWED, transport))).toBe('connected');
    });

    it(`refuses the handshake from any other origin (${transport})`, async () => {
      expect(await outcome(connectFrom(BLOCKED, transport))).toBe('rejected');
    });
  }

  it('accepts a client that sends no Origin (not a browser page)', async () => {
    expect(await outcome(connectFrom(undefined, 'websocket'))).toBe('connected');
  });
});
