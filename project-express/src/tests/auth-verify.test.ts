import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { DevMailer, setMailer } from '../lib/mailer';
import prisma from '../lib/prisma';
import { generateToken, hashToken } from '../lib/tokens';

const api = () => request(app);
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

let mailer: DevMailer;

beforeEach(async () => {
  await prisma.user.deleteMany(); // tokens are deleted with their user
  mailer = new DevMailer(false);
  setMailer(mailer);
});
afterAll(async () => {
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

async function register(email = 'jane@example.com') {
  const res = await api()
    .post('/auth/register')
    .send({ email, password: 'password123', name: 'Jane' });
  return res.body as { user: { id: number; emailVerified: boolean }; token: string };
}

/** The token inside the link of the latest email sent to `email`. */
function tokenFromEmail(email = 'jane@example.com'): string {
  const text = mailer.lastTo(email)?.text ?? '';
  return /token=([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? '';
}

const verify = (token: string) => api().get('/auth/verify-email').query({ token });

describe('registration email', () => {
  it('sends a verification link and starts unverified', async () => {
    const { user } = await register();

    expect(user.emailVerified).toBe(false);
    expect(mailer.outbox).toHaveLength(1);
    expect(mailer.outbox[0]!.to).toBe('jane@example.com');
    expect(mailer.outbox[0]!.subject).toMatch(/verify/i);
    expect(tokenFromEmail()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('stores only the hash of the emailed token', async () => {
    const { user } = await register();
    const token = tokenFromEmail();
    const rows = await prisma.verificationToken.findMany({ where: { userId: user.id } });

    expect(rows).toHaveLength(1);
    expect(rows[0]!.type).toBe('EMAIL_VERIFY');
    expect(rows[0]!.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('still registers the user when the mailer fails', async () => {
    setMailer({ send: () => Promise.reject(new Error('smtp down')) });

    const res = await api()
      .post('/auth/register')
      .send({ email: 'x@example.com', password: 'password123', name: 'X' })
      .expect(201);
    expect(res.body.token).toBeTruthy();
  });
});

describe('GET /auth/verify-email', () => {
  it('verifies the address and shows it on the profile', async () => {
    const { token } = await register();

    const res = await verify(tokenFromEmail()).expect(200);
    expect(res.body.message).toBe('Email verified');

    const me = await api().get('/auth/me').set(bearer(token)).expect(200);
    expect(me.body.emailVerified).toBe(true);
  });

  it('works only once', async () => {
    await register();
    const token = tokenFromEmail();

    await verify(token).expect(200);
    const again = await verify(token).expect(400);
    expect(again.body.message).toBe('Invalid or expired token');
  });

  it('gives the same 400 for unknown, expired and wrong-type tokens', async () => {
    const { user } = await register();

    // expired
    const expired = tokenFromEmail();
    await prisma.verificationToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

    // a password-reset token must not verify an email
    const reset = generateToken();
    await prisma.verificationToken.create({
      data: {
        userId: user.id,
        type: 'PASSWORD_RESET',
        tokenHash: reset.hash,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    for (const token of ['never-issued', expired, reset.token]) {
      const res = await verify(token).expect(400);
      expect(res.body.message).toBe('Invalid or expired token');
    }

    const me = await prisma.user.findUnique({ where: { id: user.id } });
    expect(me!.emailVerifiedAt).toBeNull();
  });

  it('rejects a missing, empty or extra query', async () => {
    await api().get('/auth/verify-email').expect(400);
    await api().get('/auth/verify-email?token=').expect(400);
    await api().get('/auth/verify-email?token=a&x=1').expect(400);
  });
});

describe('POST /auth/send-verification', () => {
  it('requires an access token', async () => {
    await api().post('/auth/send-verification').expect(401);
  });

  it('sends a new link, and only the newest link works', async () => {
    const { token } = await register();
    const first = tokenFromEmail();

    await api().post('/auth/send-verification').set(bearer(token)).expect(202);
    expect(mailer.outbox).toHaveLength(2);
    const second = tokenFromEmail();
    expect(second).not.toBe(first);

    await verify(first).expect(400);
    await verify(second).expect(200);
  });

  it('answers 409 once the email is verified', async () => {
    const { token } = await register();
    await verify(tokenFromEmail()).expect(200);

    const res = await api().post('/auth/send-verification').set(bearer(token)).expect(409);
    expect(res.body.message).toBe('Email already verified');
  });
});

describe('checkout needs a verified email', () => {
  it('returns 403 until the email is verified', async () => {
    const { token } = await register();

    const blocked = await api().post('/orders').set(bearer(token)).expect(403);
    expect(blocked.body.message).toBe('Email not verified');

    await verify(tokenFromEmail()).expect(200);

    // now it gets past the check and fails for the real reason: nothing in the cart
    const res = await api().post('/orders').set(bearer(token));
    expect(res.status).not.toBe(403);
    expect(res.body.message).toBe('Cart is empty');
  });

  it('does not block reading orders or using the cart', async () => {
    const { token } = await register();

    await api().get('/orders').set(bearer(token)).expect(200);
    await api().get('/cart').set(bearer(token)).expect(200);
  });
});
