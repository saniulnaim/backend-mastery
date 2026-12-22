import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import prisma from '../lib/prisma';
import { hashToken } from '../lib/tokens';

const api = () => request(app);
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeEach(async () => {
  await prisma.user.deleteMany(); // tokens are deleted with their user
});
afterAll(async () => {
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

async function register(email = 'jane@example.com') {
  const res = await api()
    .post('/auth/register')
    .send({ email, password: 'password123', name: 'Jane' });
  return res.body as { user: { id: number }; token: string; refreshToken: string };
}

const refresh = (refreshToken: unknown) =>
  api().post('/auth/refresh').send({ refreshToken });

describe('access and refresh tokens', () => {
  it('register and login both return an access token and a refresh token', async () => {
    const registered = await register();
    expect(registered.token).toEqual(expect.any(String));
    expect(registered.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const login = await api()
      .post('/auth/login')
      .send({ email: 'jane@example.com', password: 'password123' })
      .expect(200);
    expect(login.body.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(login.body.refreshToken).not.toBe(registered.refreshToken);
  });

  it('gives the access token a 15 minute life', async () => {
    const { token } = await register();
    const payload = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());

    expect(payload.exp - payload.iat).toBe(15 * 60);
  });

  it('stores only the hash of the refresh token', async () => {
    const { refreshToken, user } = await register();
    const rows = await prisma.refreshToken.findMany({ where: { userId: user.id } });

    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).toBe(hashToken(refreshToken));
    expect(JSON.stringify(rows)).not.toContain(refreshToken);
    expect(rows[0]!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
  });
});

describe('POST /auth/refresh', () => {
  it('returns a new working token pair and retires the old refresh token', async () => {
    const first = await register();

    const res = await refresh(first.refreshToken).expect(200);
    expect(res.body.user.id).toBe(first.user.id);
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.refreshToken).not.toBe(first.refreshToken);

    // the new access token works
    await api().get('/auth/me').set(bearer(res.body.token)).expect(200);

    // the old refresh token is dead
    await refresh(first.refreshToken).expect(401);
  });

  it('can be chained: each new refresh token works once', async () => {
    let current = (await register()).refreshToken;

    for (let i = 0; i < 3; i++) {
      const res = await refresh(current).expect(200);
      current = res.body.refreshToken;
    }
  });

  it('revokes every refresh token of the user when an old one is replayed', async () => {
    const first = await register();
    const second = (await refresh(first.refreshToken).expect(200)).body;

    // an attacker (or a buggy client) replays the first token
    await refresh(first.refreshToken).expect(401);

    // so even the legitimate newest token no longer works
    await refresh(second.refreshToken).expect(401);

    const active = await prisma.refreshToken.count({
      where: { userId: first.user.id, revokedAt: null },
    });
    expect(active).toBe(0);
  });

  it('does not touch other users when one user replays a token', async () => {
    const jane = await register();
    const bob = await register('bob@example.com');

    const next = (await refresh(jane.refreshToken).expect(200)).body;
    await refresh(jane.refreshToken).expect(401); // replay

    await refresh(bob.refreshToken).expect(200);
    expect(next.refreshToken).toBeTruthy();
  });

  it('rejects an expired refresh token', async () => {
    const { refreshToken } = await register();
    await prisma.refreshToken.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const res = await refresh(refreshToken).expect(401);
    expect(res.body.message).toBe('Refresh token expired');
  });

  it('rejects unknown tokens and an access token used as a refresh token', async () => {
    const { token } = await register();

    await refresh('not-a-real-token').expect(401);
    await refresh(token).expect(401);
  });

  it('rejects bad bodies', async () => {
    for (const body of [{}, { refreshToken: '' }, { refreshToken: 123 }, { refreshToken: 'x'.repeat(201) }, { refreshToken: 'a', extra: 1 }]) {
      const res = await api().post('/auth/refresh').send(body).expect(400);
      expect(res.body.message).toBe('Validation failed');
    }
  });

  it('stops working when the user is deleted', async () => {
    const { refreshToken, user } = await register();
    await prisma.user.delete({ where: { id: user.id } });

    await refresh(refreshToken).expect(401);
  });
});

describe('Google-only accounts', () => {
  it('cannot log in with a password', async () => {
    await prisma.user.create({
      data: { email: 'g@example.com', name: 'G', passwordHash: null, googleId: 'g-1' },
    });

    const res = await api()
      .post('/auth/login')
      .send({ email: 'g@example.com', password: 'anything123' })
      .expect(401);
    expect(res.body.message).toBe('Invalid email or password');
  });
});
