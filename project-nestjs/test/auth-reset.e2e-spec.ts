import type { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { Repository } from 'typeorm';
import {
  TokenType,
  VerificationToken,
} from '../src/auth/entities/verification-token.entity.js';
import { generateToken, hashToken } from '../src/auth/tokens.js';
import { DevMailer, Mailer } from '../src/mail/mailer.js';
import { User } from '../src/users/entities/user.entity.js';
import { bearer, createTestApp } from './helpers.js';

type Session = { user: { id: number }; token: string; refreshToken: string };

describe('Password reset (e2e)', () => {
  let app: INestApplication;
  let mailer: DevMailer;
  let users: Repository<User>;
  let tokens: Repository<VerificationToken>;

  beforeEach(async () => {
    app = await createTestApp();
    mailer = app.get(Mailer) as DevMailer;
    users = app.get(getRepositoryToken(User));
    tokens = app.get(getRepositoryToken(VerificationToken));
  });

  afterEach(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  async function register(email = 'jane@example.com'): Promise<Session> {
    const res = await http()
      .post('/auth/register')
      .send({ email, password: 'password123', name: 'Jane' });
    mailer.clear(); // forget the verification email
    return res.body;
  }

  const forgot = (email: unknown) => http().post('/auth/forgot-password').send({ email });
  const reset = (token: unknown, newPassword: unknown = 'brandnewpass1') =>
    http().post('/auth/reset-password').send({ token, newPassword });
  const login = (email: string, password: string) =>
    http().post('/auth/login').send({ email, password });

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

      const rows = await tokens.findBy({
        userId: user.id,
        type: TokenType.PASSWORD_RESET, // registration made an EMAIL_VERIFY one too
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
      await http().post('/auth/forgot-password').send({}).expect(400);
      await forgot('not-an-email').expect(400);
      await http().post('/auth/forgot-password').send({ email: 'a@b.com', x: 1 }).expect(400);
    });
  });

  describe('POST /auth/reset-password', () => {
    it('sets the new password: the old one stops working, the new one works', async () => {
      await register();
      await forgot('jane@example.com');

      await reset(resetTokenFrom()).expect(204);

      await login('jane@example.com', 'password123').then((r) => expect(r.status).toBe(401));
      await login('jane@example.com', 'brandnewpass1').expect(200);
    });

    it('ends every session but leaves other users alone', async () => {
      const jane = await register();
      const bob = await register('bob@example.com');
      await forgot('jane@example.com');

      await reset(resetTokenFrom()).expect(204);

      await http().post('/auth/refresh').send({ refreshToken: jane.refreshToken }).expect(401);
      await http().post('/auth/refresh').send({ refreshToken: bob.refreshToken }).expect(200);
    });

    it('works only once', async () => {
      await register();
      await forgot('jane@example.com');
      const token = resetTokenFrom();

      await reset(token).expect(204);
      const again = await reset(token, 'anotherpass12').expect(400);
      expect(again.body).toEqual({ message: 'Invalid or expired token' });
    });

    it('lets only one of two parallel requests win', async () => {
      await register();
      await forgot('jane@example.com');
      const token = resetTokenFrom();

      const results = await Promise.all([reset(token), reset(token)]);

      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([204, 400]);
    });

    it('gives the same 400 for unknown, expired and wrong-type tokens', async () => {
      const { user } = await register();
      await forgot('jane@example.com');
      const expired = resetTokenFrom();
      await tokens.update({ userId: user.id }, { expiresAt: new Date(Date.now() - 1000) });

      // an email-verification token must not reset a password
      const verifyToken = generateToken();
      await tokens.insert({
        userId: user.id,
        type: TokenType.EMAIL_VERIFY,
        tokenHash: verifyToken.hash,
        expiresAt: new Date(Date.now() + 3_600_000),
      });

      for (const token of ['never-issued', expired, verifyToken.token]) {
        const res = await reset(token).expect(400);
        expect(res.body).toEqual({ message: 'Invalid or expired token' });
      }

      // password unchanged
      await login('jane@example.com', 'password123').expect(200);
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
        const res = await http().post('/auth/reset-password').send(body).expect(400);
        expect(res.body.message).toBe('Validation failed');
      }

      await reset(token).expect(204); // not used up by the failed attempts
    });

    it('counts as verifying the email address', async () => {
      const { user } = await register();
      await forgot('jane@example.com');
      await reset(resetTokenFrom()).expect(204);

      const after = await users.findOneByOrFail({ id: user.id });
      expect(after.emailVerifiedAt).not.toBeNull();
    });

    it('lets a Google-only account set its first password', async () => {
      await users.save(
        users.create({ email: 'g@example.com', name: 'G', passwordHash: null, googleId: 'g-1' }),
      );
      await forgot('g@example.com').expect(202);

      await reset(resetTokenFrom('g@example.com')).expect(204);

      await login('g@example.com', 'brandnewpass1').expect(200);
    });

    it('the new access token works after logging in again', async () => {
      await register();
      await forgot('jane@example.com');
      await reset(resetTokenFrom()).expect(204);

      const res = await login('jane@example.com', 'brandnewpass1');
      await http().get('/auth/me').set(bearer(res.body.token)).expect(200);
    });
  });
});
