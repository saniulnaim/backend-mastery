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

type Session = { user: { id: number }; token: string; refreshToken: string };

async function register(email = 'jane@example.com'): Promise<Session> {
  const res = await api()
    .post('/auth/register')
    .send({ email, password: 'password123', name: 'Jane' });
  mailer.clear(); // forget the verification email
  return res.body;
}

const forgot = (email: unknown) => api().post('/auth/forgot-password').send({ email });
const reset = (token: unknown, newPassword: unknown = 'brandnewpass1') =>
  api().post('/auth/reset-password').send({ token, newPassword });

/** The reset token from the latest email sent to `email`. */
function resetTokenFrom(email = 'jane@example.com'): string {
  const text = mailer.lastTo(email)?.text ?? '';
  return /\n([A-Za-z0-9_-]{43})\n/.exec(text)?.[1] ?? '';
}

describe('POST /auth/forgot-password', () => {
  it('emails a reset token to a known address', async () => {
    const { user } = await register();

    const res = await forgot('jane@example.com').expect(202);
    expect(res.body.message).toMatch(/reset link has been sent/);

    expect(mailer.outbox).toHaveLength(1);
    expect(mailer.outbox[0]!.subject).toMatch(/reset/i);
    const token = resetTokenFrom();
    expect(token).toHaveLength(43);

    const rows = await prisma.verificationToken.findMany({
      where: { userId: user.id, type: 'PASSWORD_RESET' }, // registration made an EMAIL_VERIFY one too
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).toBe(hashToken(token)); // only the hash is stored
    expect(JSON.stringify(rows)).not.toContain(token);
    // valid for about one hour
    const ttl = rows[0]!.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(59 * 60_000);
    expect(ttl).toBeLessThanOrEqual(60 * 60_000);
  });

  it('answers exactly the same for an unknown address and sends nothing', async () => {
    await register();
    const known = await forgot('jane@example.com').expect(202);
    mailer.clear();

    const unknown = await forgot('nobody@example.com').expect(202);

    expect(unknown.body).toEqual(known.body);
    expect(mailer.outbox).toHaveLength(0);
  });

  it('is case-insensitive and ignores surrounding spaces', async () => {
    await register();
    await forgot('  JANE@Example.com ').expect(202);

    expect(mailer.lastTo('jane@example.com')).toBeDefined();
  });

  it('only the newest token works', async () => {
    await register();
    await forgot('jane@example.com').expect(202);
    const first = resetTokenFrom();
    await forgot('jane@example.com').expect(202);
    const second = resetTokenFrom();

    expect(second).not.toBe(first);
    await reset(first).expect(400);
    await reset(second).expect(204);
  });

  it('rejects a bad body', async () => {
    await api().post('/auth/forgot-password').send({}).expect(400);
    await forgot('not-an-email').expect(400);
    await api().post('/auth/forgot-password').send({ email: 'a@b.com', x: 1 }).expect(400);
  });
});

describe('POST /auth/reset-password', () => {
  it('sets the new password: the old one stops working, the new one works', async () => {
    await register();
    await forgot('jane@example.com');

    await reset(resetTokenFrom()).expect(204);

    const old = await api()
      .post('/auth/login')
      .send({ email: 'jane@example.com', password: 'password123' });
    expect(old.status).toBe(401);
    await api()
      .post('/auth/login')
      .send({ email: 'jane@example.com', password: 'brandnewpass1' })
      .expect(200);
  });

  it('ends every session but leaves other users alone', async () => {
    const jane = await register();
    const bob = await register('bob@example.com');
    await forgot('jane@example.com');

    await reset(resetTokenFrom()).expect(204);

    await api().post('/auth/refresh').send({ refreshToken: jane.refreshToken }).expect(401);
    await api().post('/auth/refresh').send({ refreshToken: bob.refreshToken }).expect(200);
  });

  it('works only once', async () => {
    await register();
    await forgot('jane@example.com');
    const token = resetTokenFrom();

    await reset(token).expect(204);
    const again = await reset(token, 'anotherpass12').expect(400);
    expect(again.body.message).toBe('Invalid or expired token');
  });

  it('gives the same 400 for unknown, expired and wrong-type tokens', async () => {
    const { user } = await register();
    await forgot('jane@example.com');
    const expired = resetTokenFrom();
    await prisma.verificationToken.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    // an email-verification token must not reset a password
    const verifyToken = generateToken();
    await prisma.verificationToken.create({
      data: {
        userId: user.id,
        type: 'EMAIL_VERIFY',
        tokenHash: verifyToken.hash,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    for (const token of ['never-issued', expired, verifyToken.token]) {
      const res = await reset(token).expect(400);
      expect(res.body.message).toBe('Invalid or expired token');
    }

    // password unchanged
    await api()
      .post('/auth/login')
      .send({ email: 'jane@example.com', password: 'password123' })
      .expect(200);
  });

  it('rejects a weak or malformed new password and keeps the token usable', async () => {
    await register();
    await forgot('jane@example.com');
    const token = resetTokenFrom();

    for (const body of [
      { token, newPassword: 'short' },
      { token, newPassword: 'x'.repeat(73) },
      { token },
      { newPassword: 'brandnewpass1' },
      { token, newPassword: 'brandnewpass1', extra: 1 },
    ]) {
      const res = await api().post('/auth/reset-password').send(body).expect(400);
      expect(res.body.message).toBe('Validation failed');
    }

    await reset(token).expect(204); // not used up by the failed attempts
  });

  it('counts as verifying the email address', async () => {
    const { user } = await register();
    await forgot('jane@example.com');
    await reset(resetTokenFrom()).expect(204);

    const after = await prisma.user.findUnique({ where: { id: user.id } });
    expect(after!.emailVerifiedAt).not.toBeNull();
  });

  it('lets a Google-only account set its first password', async () => {
    await prisma.user.create({
      data: { email: 'g@example.com', name: 'G', passwordHash: null, googleId: 'g-1' },
    });
    await forgot('g@example.com').expect(202);

    await reset(resetTokenFrom('g@example.com')).expect(204);

    await api()
      .post('/auth/login')
      .send({ email: 'g@example.com', password: 'brandnewpass1' })
      .expect(200);
  });

  it('the new access token works after logging in again', async () => {
    await register();
    await forgot('jane@example.com');
    await reset(resetTokenFrom()).expect(204);

    const login = await api()
      .post('/auth/login')
      .send({ email: 'jane@example.com', password: 'brandnewpass1' });
    await api().get('/auth/me').set(bearer(login.body.token)).expect(200);
  });
});
