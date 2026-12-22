import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { DevMailer, setMailer } from '../lib/mailer';
import prisma from '../lib/prisma';

const api = () => request(app);

// every limited route allows this many requests, then answers 429
const LIMIT = 3;
let saved: string | undefined;

beforeAll(() => {
  saved = process.env.AUTH_RATE_LIMIT_MAX;
  process.env.AUTH_RATE_LIMIT_MAX = String(LIMIT);
});
afterAll(async () => {
  process.env.AUTH_RATE_LIMIT_MAX = saved ?? '10000';
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});
beforeEach(() => setMailer(new DevMailer(false)));

const login = () =>
  api().post('/auth/login').send({ email: 'nobody@example.com', password: 'wrong-password' });

describe('rate limiting', () => {
  it('login: allows the limit, then answers 429 with a Retry-After header', async () => {
    for (let i = 0; i < LIMIT; i++) {
      expect((await login()).status).toBe(401); // wrong password, but allowed to try
    }

    const blocked = await login();
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toBe('Too many attempts, try again later');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.headers['ratelimit']).toBeDefined();
  });

  it('keeps a separate counter per route', async () => {
    // login is already used up by the previous test, forgot-password is not
    for (let i = 0; i < LIMIT; i++) {
      await api().post('/auth/forgot-password').send({ email: 'a@example.com' }).expect(202);
    }
    await api().post('/auth/forgot-password').send({ email: 'a@example.com' }).expect(429);

    // reset-password has its own counter too
    for (let i = 0; i < LIMIT; i++) {
      await api().post('/auth/reset-password').send({ token: 'x', newPassword: 'password123' }).expect(400);
    }
    await api().post('/auth/reset-password').send({ token: 'x', newPassword: 'password123' }).expect(429);

    for (let i = 0; i < LIMIT; i++) {
      await api().post('/auth/google').send({ idToken: 'x' }); // any answer except 429
    }
    expect((await api().post('/auth/google').send({ idToken: 'x' })).status).toBe(429);
  });

  it('does not limit the other auth routes', async () => {
    for (let i = 0; i < LIMIT + 3; i++) {
      await api()
        .post('/auth/register')
        .send({ email: `u${i}@example.com`, password: 'password123', name: 'U' })
        .expect(201);
    }
    await api().post('/auth/refresh').send({ refreshToken: 'x' }).expect(401);
  });
});
