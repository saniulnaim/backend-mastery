import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import {
  RealGoogleVerifier,
  setGoogleVerifier,
  type GoogleIdentity,
  type GoogleVerifier,
} from '../lib/google';
import prisma from '../lib/prisma';

const api = () => request(app);
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Pretends to be Google: a token is "ok:<sub>:<email>:<verified>" or it is invalid. */
const fakeGoogle: GoogleVerifier = {
  async verify(idToken: string): Promise<GoogleIdentity> {
    const [kind, sub, email, verified] = idToken.split(':');

    if (kind !== 'ok' || !sub || !email) {
      throw new Error('bad token');
    }

    return { sub, email, emailVerified: verified !== 'unverified', name: 'Gina Google' };
  },
};

const google = (idToken: unknown) => api().post('/auth/google').send({ idToken });

beforeEach(async () => {
  await prisma.user.deleteMany();
  setGoogleVerifier(fakeGoogle);
});
afterAll(async () => {
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

describe('POST /auth/google', () => {
  it('creates a verified, password-less account on first sign-in', async () => {
    const res = await google('ok:g-1:gina@example.com').expect(200);

    expect(res.body.user).toMatchObject({
      email: 'gina@example.com',
      name: 'Gina Google',
      role: 'CUSTOMER',
      emailVerified: true,
    });
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.refreshToken).toHaveLength(43);

    const row = await prisma.user.findUnique({ where: { email: 'gina@example.com' } });
    expect(row).toMatchObject({ googleId: 'g-1', passwordHash: null });

    // the issued tokens really work
    await api().get('/auth/me').set(bearer(res.body.token)).expect(200);
    await api().post('/auth/refresh').send({ refreshToken: res.body.refreshToken }).expect(200);
  });

  it('signs the same person in again without creating a second account', async () => {
    const first = await google('ok:g-1:gina@example.com').expect(200);
    const second = await google('ok:g-1:gina@example.com').expect(200);

    expect(second.body.user.id).toBe(first.body.user.id);
    expect(await prisma.user.count()).toBe(1);
  });

  it('still finds the account by Google id after the email changed at Google', async () => {
    const first = await google('ok:g-1:gina@example.com').expect(200);
    const again = await google('ok:g-1:gina.new@example.com').expect(200);

    expect(again.body.user.id).toBe(first.body.user.id);
    expect(again.body.user.email).toBe('gina@example.com');
  });

  it('links an existing password account with the same email', async () => {
    const reg = await api()
      .post('/auth/register')
      .send({ email: 'gina@example.com', password: 'password123', name: 'Gina' });

    const res = await google('ok:g-9:gina@example.com').expect(200);

    expect(res.body.user.id).toBe(reg.body.user.id);
    expect(res.body.user.emailVerified).toBe(true); // Google confirmed the address
    expect(await prisma.user.count()).toBe(1);

    // the password still works too
    await api()
      .post('/auth/login')
      .send({ email: 'gina@example.com', password: 'password123' })
      .expect(200);
  });

  it('refuses an email that Google has not verified, and creates nothing', async () => {
    const res = await google('ok:g-1:gina@example.com:unverified').expect(401);

    expect(res.body.message).toBe('Google email is not verified');
    expect(await prisma.user.count()).toBe(0);
  });

  it('does not take over an account already linked to another Google id', async () => {
    await google('ok:g-1:gina@example.com').expect(200);

    const res = await google('ok:g-2:gina@example.com').expect(409);
    expect(res.body.message).toBe('This email is linked to a different Google account');
  });

  it('rejects an invalid token with a plain 401', async () => {
    const res = await google('garbage').expect(401);
    expect(res.body.message).toBe('Invalid Google token');
  });

  it('rejects bad bodies', async () => {
    for (const body of [{}, { idToken: '' }, { idToken: 5 }, { idToken: 'x'.repeat(4097) }, { idToken: 'a', x: 1 }]) {
      const res = await api().post('/auth/google').send(body).expect(400);
      expect(res.body.message).toBe('Validation failed');
    }
  });

  it('a Google-only account cannot log in with a password', async () => {
    await google('ok:g-1:gina@example.com').expect(200);

    const res = await api()
      .post('/auth/login')
      .send({ email: 'gina@example.com', password: 'anything123' });
    expect(res.status).toBe(401);
  });
});

describe('the real verifier', () => {
  it('answers 503 when GOOGLE_CLIENT_ID is not set', async () => {
    setGoogleVerifier(new RealGoogleVerifier());
    const saved = process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_ID;

    try {
      const res = await google('some-token').expect(503);
      expect(res.body.message).toBe('Google login is not configured');
    } finally {
      if (saved !== undefined) process.env.GOOGLE_CLIENT_ID = saved;
    }
  });

  it('rejects a token that Google would not accept (no network needed)', async () => {
    setGoogleVerifier(new RealGoogleVerifier());
    process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';

    try {
      // not even a JWT: the library fails before any network call
      const res = await google('this-is-not-a-jwt').expect(401);
      expect(res.body.message).toBe('Invalid Google token');
    } finally {
      delete process.env.GOOGLE_CLIENT_ID;
    }
  });
});
