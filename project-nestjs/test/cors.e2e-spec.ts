import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { DEFAULT_CORS_ORIGIN } from './../src/common/cors.js';
import {
  socketToken,
  startSocketApp,
  stopSocketApp,
  type SocketApp,
} from './socket-helpers.js';

const ALLOWED = DEFAULT_CORS_ORIGIN; // http://localhost:4200
const BLOCKED = 'https://evil.example.com';

let s: SocketApp;

beforeAll(async () => {
  s = await startSocketApp();
});

afterEach(() => {
  delete process.env.CORS_ORIGIN;
  s.disconnectAll();
});

afterAll(() => stopSocketApp(s.app));

/** Resolves 'connected' or 'rejected', whichever happens first. */
function outcome(client: ClientSocket): Promise<'connected' | 'rejected'> {
  return new Promise((resolve) => {
    client.once('connect', () => resolve('connected'));
    client.once('connect_error', () => resolve('rejected'));
  });
}

/** A client that sends `origin` like a browser page on that origin would. */
function connectFrom(origin: string, transport: 'websocket' | 'polling') {
  return s.newClient({
    transports: [transport],
    extraHeaders: { Origin: origin },
    auth: { token: socketToken(1) },
  });
}

describe('CORS on the REST API', () => {
  it('sends Access-Control-Allow-Origin to an allowed origin', async () => {
    const res = await request(s.app.getHttpServer())
      .get('/')
      .set('Origin', ALLOWED);

    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED);
  });

  it('sends no Access-Control-Allow-Origin to any other origin', async () => {
    const res = await request(s.app.getHttpServer())
      .get('/')
      .set('Origin', BLOCKED);

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers the preflight for /auth/login only for an allowed origin', async () => {
    const preflight = (origin: string) =>
      request(s.app.getHttpServer())
        .options('/auth/login')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type');

    expect(
      (await preflight(ALLOWED)).headers['access-control-allow-origin'],
    ).toBe(ALLOWED);
    expect(
      (await preflight(BLOCKED)).headers['access-control-allow-origin'],
    ).toBeUndefined();
  });

  it('reads a comma-separated list from CORS_ORIGIN', async () => {
    process.env.CORS_ORIGIN = 'http://a.test, http://b.test';
    const originHeader = async (origin: string) =>
      (await request(s.app.getHttpServer()).get('/').set('Origin', origin))
        .headers['access-control-allow-origin'];

    expect(await originHeader('http://a.test')).toBe('http://a.test');
    expect(await originHeader('http://b.test')).toBe('http://b.test');
    // the default no longer applies once CORS_ORIGIN is set
    expect(await originHeader(ALLOWED)).toBeUndefined();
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
    expect(await outcome(s.connectAs(1))).toBe('connected');
  });
});
