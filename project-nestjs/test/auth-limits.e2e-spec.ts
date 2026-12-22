import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './helpers.js';

// every limited route allows this many requests, then answers 429
const LIMIT = 3;

describe('Auth rate limits (e2e)', () => {
  let app: INestApplication;
  let saved: string | undefined;

  beforeEach(async () => {
    saved = process.env.AUTH_RATE_LIMIT_MAX;
    process.env.AUTH_RATE_LIMIT_MAX = String(LIMIT);
    app = await createTestApp(); // fresh app = fresh counters
  });

  afterEach(async () => {
    await app.close();
    process.env.AUTH_RATE_LIMIT_MAX = saved ?? '10000';
  });

  const http = () => request(app.getHttpServer());
  const login = () =>
    http().post('/auth/login').send({ email: 'nobody@example.com', password: 'wrong-password' });

  it('login: allows the limit, then answers 429 with a Retry-After header', async () => {
    for (let i = 0; i < LIMIT; i++) {
      expect((await login()).status).toBe(401); // wrong password, but allowed to try
    }

    const blocked = await login();
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ message: 'Too many attempts, try again later' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('keeps a separate counter per route', async () => {
    for (let i = 0; i < LIMIT; i++) {
      expect((await login()).status).toBe(401);
    }
    expect((await login()).status).toBe(429);

    // login is used up, forgot-password is not
    for (let i = 0; i < LIMIT; i++) {
      await http().post('/auth/forgot-password').send({ email: 'a@example.com' }).expect(202);
    }
    await http().post('/auth/forgot-password').send({ email: 'a@example.com' }).expect(429);

    for (let i = 0; i < LIMIT; i++) {
      await http()
        .post('/auth/reset-password')
        .send({ token: 'x', newPassword: 'password123' })
        .expect(400);
    }
    await http()
      .post('/auth/reset-password')
      .send({ token: 'x', newPassword: 'password123' })
      .expect(429);

    for (let i = 0; i < LIMIT; i++) {
      await http().post('/auth/google').send({ idToken: 'x' }); // any answer except 429
    }
    expect((await http().post('/auth/google').send({ idToken: 'x' })).status).toBe(429);
  });

  it('does not limit the other auth routes', async () => {
    for (let i = 0; i < LIMIT + 3; i++) {
      await http()
        .post('/auth/register')
        .send({ email: `u${i}@example.com`, password: 'password123', name: 'U' })
        .expect(201);
    }
    await http().post('/auth/refresh').send({ refreshToken: 'x' }).expect(401);
  });
});
