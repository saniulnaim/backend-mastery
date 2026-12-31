import { createPublicKey } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../app.js';
import { keys } from '../lib/keys.js';
import prisma from '../lib/prisma.js';
import { seedAdmin } from '../lib/seed-admin.js';
import { TOKEN_AUDIENCE, TOKEN_ISSUER } from '../lib/tokens.js';

const alice = { email: 'alice@example.com', password: 'password123', name: 'Alice' };

beforeEach(async () => {
  await prisma.user.deleteMany();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const register = (body: object = alice) => request(app).post('/auth/register').send(body);
const login = (body: object) => request(app).post('/auth/login').send(body);
const me = (token: string) => request(app).get('/auth/me').set('Authorization', `Bearer ${token}`);

describe('GET /health', () => {
  it('reports ok when the database answers', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'auth-service' });
  });
});

describe('POST /auth/register', () => {
  it('creates a customer and returns a token, without the password hash', async () => {
    const res = await register();

    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({ id: expect.any(Number), email: alice.email, name: 'Alice', role: 'CUSTOMER' });
    expect(res.body.user).not.toHaveProperty('passwordHash');
    expect(res.body.token).toEqual(expect.any(String));
  });

  it('normalises the email before saving it', async () => {
    const res = await register({ ...alice, email: '  Alice@Example.COM ' });

    expect(res.body.user.email).toBe('alice@example.com');
  });

  it('refuses an email that is already registered (409 from the unique index, not 500)', async () => {
    await register();
    const res = await register({ ...alice, email: 'ALICE@example.com' });

    expect(res.status).toBe(409);
    expect(res.body.message).toBe('Email already registered');
  });

  it('validates the body', async () => {
    const res = await register({ email: 'not-an-email', password: 'short', name: '' });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation failed');
  });
});

it('refuses a NUL character in a name or email with 400, not 500', async () => {
  expect((await register({ ...alice, name: 'a\0b' })).status).toBe(400);
  expect((await register({ ...alice, email: 'a\0@example.com' })).status).toBe(400);
  expect((await login({ email: 'a\0@example.com', password: 'password123' })).status).toBe(400);
});

describe('POST /auth/login', () => {
  it('returns a token for the right password', async () => {
    await register();
    const res = await login({ email: alice.email, password: alice.password });

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(alice.email);
    expect(res.body.token).toEqual(expect.any(String));
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await register();
    const wrongPassword = await login({ email: alice.email, password: 'wrong-password' });
    const unknownEmail = await login({ email: 'nobody@example.com', password: alice.password });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });

  it('still runs bcrypt for an unknown email, so it takes as long as a wrong password', async () => {
    const compare = vi.spyOn(bcrypt, 'compare');

    const res = await login({ email: 'nobody@example.com', password: alice.password });

    expect(res.status).toBe(401);
    expect(compare).toHaveBeenCalledOnce();
  });
});

describe('the JWT', () => {
  it('is RS256, with the user id, role, issuer and audience', async () => {
    const { token, user } = (await register()).body;
    const { header, payload } = jwt.decode(token, { complete: true }) as jwt.Jwt & { payload: jwt.JwtPayload };

    expect(header.alg).toBe('RS256');
    expect(payload).toMatchObject({ sub: String(user.id), role: 'CUSTOMER', iss: TOKEN_ISSUER, aud: TOKEN_AUDIENCE });
  });

  it('can be verified with the public key alone (what products-service will do)', async () => {
    const { token, user } = (await register()).body;
    const payload = jwt.verify(token, process.env.TEST_JWT_PUBLIC_KEY as string, {
      algorithms: ['RS256'],
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
    }) as jwt.JwtPayload;

    expect(payload.sub).toBe(String(user.id));
  });
});

describe('GET /.well-known/jwks.json', () => {
  it('publishes one RS256 public key, with no private parts', async () => {
    const res = await request(app).get('/.well-known/jwks.json');

    expect(res.status).toBe(200);
    expect(res.body.keys).toHaveLength(1);
    const [key] = res.body.keys;
    expect(key).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig', kid: expect.any(String) });
    // d, p, q, dp, dq and qi are the private half of an RSA key: never publish them.
    for (const secret of ['d', 'p', 'q', 'dp', 'dq', 'qi']) expect(key).not.toHaveProperty(secret);
  });

  it("matches the kid in each token's header", async () => {
    const { token } = (await register()).body;
    const [key] = (await request(app).get('/.well-known/jwks.json')).body.keys;

    expect(jwt.decode(token, { complete: true })?.header.kid).toBe(key.kid);
  });

  it('is enough to verify a token (what products-service will do)', async () => {
    const { token, user } = (await register()).body;
    const [key] = (await request(app).get('/.well-known/jwks.json')).body.keys;
    const payload = jwt.verify(token, createPublicKey({ key, format: 'jwk' }), {
      algorithms: ['RS256'],
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
    }) as jwt.JwtPayload;

    expect(payload.sub).toBe(String(user.id));
  });
});

describe('GET /auth/me', () => {
  it('returns the current user for a valid token', async () => {
    const { token, user } = (await register()).body;
    const res = await me(token);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(user);
  });

  it('requires a token', async () => {
    expect((await request(app).get('/auth/me')).status).toBe(401);
  });

  it('refuses a token whose payload was changed (e.g. role raised to ADMIN)', async () => {
    const { token } = (await register()).body;
    const [header, , signature] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: '1', role: 'ADMIN', iss: TOKEN_ISSUER, aud: TOKEN_AUDIENCE })).toString('base64url');

    expect((await me(`${header}.${forged}.${signature}`)).status).toBe(401);
  });

  it('refuses an HS256 token signed with the public key as the secret', async () => {
    // The classic RS256 attack: the public key is public, so if the server let
    // the token pick its algorithm, anyone could sign tokens with it.
    const { user } = (await register()).body;
    const forged = jwt.sign({ role: 'ADMIN' }, process.env.TEST_JWT_PUBLIC_KEY as string, {
      algorithm: 'HS256',
      keyid: keys().kid,
      subject: String(user.id),
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
    });

    expect((await me(forged)).status).toBe(401);
  });

  it('refuses a token for another audience, even with the right key', async () => {
    const { user } = (await register()).body;
    const other = jwt.sign({ role: 'CUSTOMER' }, process.env.JWT_PRIVATE_KEY as string, {
      algorithm: 'RS256',
      keyid: keys().kid,
      subject: String(user.id),
      issuer: TOKEN_ISSUER,
      audience: 'some-other-app',
    });

    expect((await me(other)).status).toBe(401);
  });

  it('refuses an expired token', async () => {
    const { user } = (await register()).body;
    const expired = jwt.sign({ role: 'CUSTOMER' }, process.env.JWT_PRIVATE_KEY as string, {
      algorithm: 'RS256',
      keyid: keys().kid,
      subject: String(user.id),
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
      expiresIn: -10,
    });

    expect((await me(expired)).status).toBe(401);
  });

  it('refuses a valid token for a user who no longer exists', async () => {
    const { token } = (await register()).body;
    await prisma.user.deleteMany();

    expect((await me(token)).status).toBe(401);
  });
});

describe('seeding the admin', () => {
  it('creates an admin who can log in, and leaves an existing one alone', async () => {
    vi.stubEnv('ADMIN_EMAIL', ' Boss@Example.com ');
    vi.stubEnv('ADMIN_PASSWORD', 'first-password');
    const admin = await seedAdmin();

    vi.stubEnv('ADMIN_PASSWORD', 'second-password');
    expect((await seedAdmin()).id).toBe(admin.id);

    const res = await login({ email: 'boss@example.com', password: 'first-password' });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('ADMIN');
  });

  it('fails, and changes nothing, if the email belongs to a customer', async () => {
    await register();
    vi.stubEnv('ADMIN_EMAIL', alice.email);
    vi.stubEnv('ADMIN_PASSWORD', 'admin-password');

    await expect(seedAdmin()).rejects.toThrow('is not an admin');
    expect(await prisma.user.findUnique({ where: { email: alice.email } })).toMatchObject({ role: 'CUSTOMER' });
  });

  it.each(['', 'short', 'x'.repeat(73)])('refuses to run with ADMIN_PASSWORD %j', async (password) => {
    vi.stubEnv('ADMIN_PASSWORD', password);

    await expect(seedAdmin()).rejects.toThrow('Set ADMIN_PASSWORD');
    expect(await prisma.user.count()).toBe(0);
  });
});

it('answers unknown routes with 404 JSON', async () => {
  const res = await request(app).get('/nope');

  expect(res.status).toBe(404);
  expect(res.body.message).toContain('Route not found');
});
