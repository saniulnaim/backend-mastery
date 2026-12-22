import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import prisma from '../lib/prisma';

const api = () => request(app);
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeEach(async () => {
  await prisma.user.deleteMany(); // tokens are deleted with their user
});
afterAll(async () => {
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

type Session = { token: string; refreshToken: string };

async function register(email = 'jane@example.com'): Promise<Session> {
  const res = await api()
    .post('/auth/register')
    .send({ email, password: 'password123', name: 'Jane' });
  return res.body;
}

async function login(email = 'jane@example.com', password = 'password123') {
  return api().post('/auth/login').send({ email, password });
}

const refresh = (refreshToken: string) =>
  api().post('/auth/refresh').send({ refreshToken });

describe('POST /auth/logout', () => {
  it('revokes that refresh token only', async () => {
    const phone = await register();
    const laptop = (await login()).body as Session;

    await api().post('/auth/logout').send({ refreshToken: phone.refreshToken }).expect(204);

    await refresh(phone.refreshToken).expect(401);
    await refresh(laptop.refreshToken).expect(200); // other device unaffected
  });

  it('does not sign other devices out when a logged-out token is used again', async () => {
    const phone = await register();
    const laptop = (await login()).body as Session;

    await api().post('/auth/logout').send({ refreshToken: phone.refreshToken }).expect(204);
    // a late request from the logged-out device: plain 401, not "stolen token"
    await refresh(phone.refreshToken).expect(401);
    await refresh(laptop.refreshToken).expect(200);
  });

  it('needs no access token and always answers 204', async () => {
    await api().post('/auth/logout').send({ refreshToken: 'never-issued' }).expect(204);

    const { refreshToken } = await register();
    await api().post('/auth/logout').send({ refreshToken }).expect(204);
    await api().post('/auth/logout').send({ refreshToken }).expect(204); // again
  });

  it('rejects a bad body', async () => {
    await api().post('/auth/logout').send({}).expect(400);
    await api().post('/auth/logout').send({ refreshToken: 5 }).expect(400);
  });
});

describe('POST /auth/logout-all', () => {
  it('requires an access token', async () => {
    await api().post('/auth/logout-all').expect(401);
  });

  it('revokes every refresh token of the user and nobody elses', async () => {
    const phone = await register();
    const laptop = (await login()).body as Session;
    const bob = await register('bob@example.com');

    await api().post('/auth/logout-all').set(bearer(phone.token)).expect(204);

    await refresh(phone.refreshToken).expect(401);
    await refresh(laptop.refreshToken).expect(401);
    await refresh(bob.refreshToken).expect(200);
  });

  it('leaves the current access token valid until it expires', async () => {
    const { token } = await register();
    await api().post('/auth/logout-all').set(bearer(token)).expect(204);

    await api().get('/auth/me').set(bearer(token)).expect(200);
  });
});

describe('POST /auth/change-password', () => {
  const change = (token: string, body: unknown) =>
    api().post('/auth/change-password').set(bearer(token)).send(body as object);

  it('requires an access token', async () => {
    await api()
      .post('/auth/change-password')
      .send({ currentPassword: 'password123', newPassword: 'newpassword1' })
      .expect(401);
  });

  it('changes the password: old one stops working, new one works', async () => {
    const { token } = await register();

    await change(token, {
      currentPassword: 'password123',
      newPassword: 'newpassword1',
    }).expect(204);

    await login('jane@example.com', 'password123').then((r) => expect(r.status).toBe(401));
    await login('jane@example.com', 'newpassword1').then((r) => expect(r.status).toBe(200));
  });

  it('ends every session (all refresh tokens) but not other users', async () => {
    const phone = await register();
    const laptop = (await login()).body as Session;
    const bob = await register('bob@example.com');

    await change(phone.token, {
      currentPassword: 'password123',
      newPassword: 'newpassword1',
    }).expect(204);

    await refresh(phone.refreshToken).expect(401);
    await refresh(laptop.refreshToken).expect(401);
    await refresh(bob.refreshToken).expect(200);
  });

  it('rejects a wrong current password with 400 and changes nothing', async () => {
    const { token, refreshToken } = await register();

    const res = await change(token, {
      currentPassword: 'wrong-password',
      newPassword: 'newpassword1',
    }).expect(400);
    expect(res.body.message).toBe('Current password is incorrect');

    await login('jane@example.com', 'password123').then((r) => expect(r.status).toBe(200));
    await refresh(refreshToken).expect(200); // sessions untouched
  });

  it('rejects a weak, identical or malformed new password', async () => {
    const { token } = await register();

    for (const body of [
      { currentPassword: 'password123', newPassword: 'short' },
      { currentPassword: 'password123', newPassword: 'x'.repeat(73) },
      { currentPassword: 'password123', newPassword: 'password123' },
      { currentPassword: 'password123' },
      { newPassword: 'newpassword1' },
      { currentPassword: 'password123', newPassword: 'newpassword1', extra: true },
    ]) {
      const res = await change(token, body).expect(400);
      expect(res.body.message).toBe('Validation failed');
    }
  });

  it('is refused for a Google-only account (no password to check)', async () => {
    const user = await prisma.user.create({
      data: { email: 'g@example.com', name: 'G', passwordHash: null, googleId: 'g-1' },
    });
    const { signToken } = await import('../lib/auth');
    const token = signToken({ id: user.id, role: user.role });

    const res = await change(token, {
      currentPassword: 'whatever123',
      newPassword: 'newpassword1',
    }).expect(400);
    expect(res.body.message).toBe('Current password is incorrect');
  });
});
