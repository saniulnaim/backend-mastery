import type { NestExpressApplication } from '@nestjs/platform-express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { DataSource, type Repository } from 'typeorm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { seedAdmin } from '../src/database/seed-admin.js';
import { User } from '../src/users/user.entity.js';
import { createApp } from './create-app.js';

const alice = {
  email: 'alice@example.com',
  password: 'password123',
  name: 'Alice',
};

let app: NestExpressApplication;
let users: Repository<User>;

beforeAll(async () => {
  app = await createApp();
  users = app.get(DataSource).getRepository(User);
});

beforeEach(async () => {
  await users.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await users.clear();
  await app.close();
});

const http = () => request(app.getHttpServer());
const register = (body: object = alice) =>
  http().post('/auth/register').send(body);
const login = (body: object) => http().post('/auth/login').send(body);
const me = (authorization: string) =>
  http().get('/auth/me').set('Authorization', authorization);

describe('POST /auth/register', () => {
  it('creates a customer and returns a token, without the password hash', async () => {
    const res = await register();

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      user: {
        id: expect.any(Number),
        email: alice.email,
        name: 'Alice',
        role: 'CUSTOMER',
      },
      token: expect.any(String),
    });
  });

  it('stores a bcrypt hash, not the password', async () => {
    await register();
    const { passwordHash } = await users.findOneByOrFail({
      email: alice.email,
    });

    expect(await bcrypt.compare(alice.password, passwordHash)).toBe(true);
  });

  it('normalises the email before saving it', async () => {
    const res = await register({ ...alice, email: '  Alice@Example.COM ' });

    expect(res.body.user.email).toBe('alice@example.com');
  });

  it('refuses an email that is already registered', async () => {
    await register();
    const res = await register({ ...alice, email: 'ALICE@example.com' });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: 'Email already registered' });
  });

  it('creates one user when signups for the same email arrive together, and answers the rest 409', async () => {
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => register()),
    );

    expect(responses.map((res) => res.status).sort((a, b) => a - b)).toEqual([
      201, 409, 409, 409, 409,
    ]);
    expect(await users.count()).toBe(1);
  });

  it.each([
    ['a bad email', { ...alice, email: 'nope' }, 'email'],
    ['a short password', { ...alice, password: 'short' }, 'password'],
    [
      'a password bcrypt would cut off',
      { ...alice, password: 'x'.repeat(73) },
      'password',
    ],
    ['an empty name', { ...alice, name: '  ' }, 'name'],
    ['a NUL character in the name', { ...alice, name: 'a\0b' }, 'name'],
    ['a NUL character in the email', { ...alice, email: 'a\0@b.co' }, 'email'],
  ])('refuses %s', async (_name, body, field) => {
    const res = await register(body);

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation failed');
    expect(res.body.errors[0].path).toEqual([field]);
  });

  it('refuses extra fields, so nobody can sign up as an admin', async () => {
    const res = await register({ ...alice, role: 'ADMIN' });

    expect(res.status).toBe(400);
    expect(await users.count()).toBe(0);
  });

  it('takes JSON only: a form or an empty body is a 400', async () => {
    expect(
      (await http().post('/auth/register').type('form').send(alice)).status,
    ).toBe(400);
    expect((await http().post('/auth/register')).status).toBe(400);
  });
});

describe('POST /auth/login', () => {
  it('returns a token for the right password', async () => {
    const registered = await register();
    const res = await login({
      email: ' ALICE@example.com',
      password: alice.password,
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      user: registered.body.user,
      token: expect.any(String),
    });
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await register();
    const wrong = await login({
      email: alice.email,
      password: 'wrong-password',
    });
    const unknown = await login({
      email: 'bob@example.com',
      password: 'wrong-password',
    });

    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual({ message: 'Invalid email or password' });
    expect([unknown.status, unknown.body]).toEqual([wrong.status, wrong.body]);
  });

  it('refuses a NUL character in the email with 400, not 500', async () => {
    const res = await login({ email: 'a\0@example.com', password: 'x' });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation failed');
  });

  it('still runs bcrypt for an unknown email, so it takes as long as a wrong password', async () => {
    const compare = vi.spyOn(bcrypt, 'compare');
    await login({ email: 'bob@example.com', password: 'wrong-password' });

    expect(compare).toHaveBeenCalledOnce();
    expect(bcrypt.getRounds(compare.mock.calls[0]?.[1] as string)).toBe(10);
  });
});

describe('GET /auth/me', () => {
  it('returns the current user for a valid token', async () => {
    const { body } = await register();
    const res = await me(`Bearer ${body.token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(body.user);
  });

  // The token checks themselves are in tokens.spec.ts.
  it('answers 401 without a valid token', async () => {
    const { body } = await register();

    for (const header of [
      '',
      'Bearer',
      'Bearer garbage',
      `Basic ${body.token}`,
      `Bearer ${body.token}x`,
    ]) {
      const res = await me(header);
      expect([header, res.status, res.body]).toEqual([
        header,
        401,
        { message: 'Unauthorized' },
      ]);
    }
  });

  it('refuses a valid token for a user who no longer exists', async () => {
    const { body } = await register();
    await users.delete({ id: body.user.id });

    expect((await me(`Bearer ${body.token}`)).status).toBe(401);
  });
});

describe('seeding the admin', () => {
  const seed = () => seedAdmin(app.get(DataSource));

  it('creates an admin who can log in, and leaves an existing one alone', async () => {
    vi.stubEnv('ADMIN_EMAIL', ' Boss@Example.com ');
    vi.stubEnv('ADMIN_PASSWORD', 'first-password');
    const admin = await seed();

    vi.stubEnv('ADMIN_PASSWORD', 'second-password');
    expect((await seed()).id).toBe(admin.id);

    const res = await login({
      email: 'boss@example.com',
      password: 'first-password',
    });
    expect(res.status).toBe(200);
    expect(jwt.decode(res.body.token)).toMatchObject({
      sub: String(admin.id),
      role: 'ADMIN',
    });
  });

  it('fails, and changes nothing, if the email belongs to a customer', async () => {
    await register();
    vi.stubEnv('ADMIN_EMAIL', alice.email);
    vi.stubEnv('ADMIN_PASSWORD', 'admin-password');

    await expect(seed()).rejects.toThrow('is not an admin');
    expect((await users.findOneByOrFail({ email: alice.email })).role).toBe(
      'CUSTOMER',
    );
  });

  it.each([undefined, '', 'short', 'x'.repeat(73)])(
    'refuses to run with ADMIN_PASSWORD %j',
    async (password) => {
      vi.stubEnv('ADMIN_PASSWORD', password);

      await expect(seed()).rejects.toThrow('Set ADMIN_PASSWORD');
      expect(await users.count()).toBe(0);
    },
  );
});
