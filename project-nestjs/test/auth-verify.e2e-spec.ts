import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import {
  TokenType,
  VerificationToken,
} from '../src/auth/entities/verification-token.entity.js';
import { generateToken, hashToken } from '../src/auth/tokens.js';
import { DevMailer, Mailer, type Email } from '../src/mail/mailer.js';
import { User } from '../src/users/entities/user.entity.js';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter.js';
import { bearer, createTestApp } from './helpers.js';

describe('Email verification (e2e)', () => {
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

  async function register(email = 'jane@example.com') {
    const res = await http()
      .post('/auth/register')
      .send({ email, password: 'password123', name: 'Jane' });
    return res.body as { user: { id: number; emailVerified: boolean }; token: string };
  }

  /** The token inside the link of the latest email sent to `email`. */
  function tokenFromEmail(email = 'jane@example.com'): string {
    const text = mailer.lastTo(email)?.text ?? '';
    return /token=([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? '';
  }

  const verify = (token: string) => http().get('/auth/verify-email').query({ token });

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
      const rows = await tokens.findBy({ userId: user.id });

      expect(rows).toHaveLength(1);
      expect(rows[0]!.type).toBe(TokenType.EMAIL_VERIFY);
      expect(rows[0]!.tokenHash).toBe(hashToken(token));
      expect(JSON.stringify(rows)).not.toContain(token);
    });

    it('still registers the user when the mailer fails', async () => {
      @Injectable()
      class FailingMailer extends Mailer {
        send(_email: Email): Promise<void> {
          return Promise.reject(new Error('smtp down'));
        }
      }

      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(Mailer)
        .useClass(FailingMailer)
        .compile();
      const failing = moduleRef.createNestApplication();
      failing.useGlobalFilters(new AllExceptionsFilter());
      await failing.init();

      try {
        const res = await request(failing.getHttpServer())
          .post('/auth/register')
          .send({ email: 'x@example.com', password: 'password123', name: 'X' })
          .expect(201);
        expect(res.body.token).toBeTruthy();
      } finally {
        await failing.close();
      }
    });
  });

  describe('GET /auth/verify-email', () => {
    it('verifies the address and shows it on the profile', async () => {
      const { token } = await register();

      const res = await verify(tokenFromEmail()).expect(200);
      expect(res.body).toEqual({ message: 'Email verified' });

      const me = await http().get('/auth/me').set(bearer(token)).expect(200);
      expect(me.body.emailVerified).toBe(true);
    });

    it('works only once', async () => {
      await register();
      const token = tokenFromEmail();

      await verify(token).expect(200);
      const again = await verify(token).expect(400);
      expect(again.body).toEqual({ message: 'Invalid or expired token' });
    });

    it('lets only one of two parallel requests win', async () => {
      await register();
      const token = tokenFromEmail();

      const results = await Promise.all([verify(token), verify(token)]);

      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 400]);
    });

    it('gives the same 400 for unknown, expired and wrong-type tokens', async () => {
      const { user } = await register();

      const expired = tokenFromEmail();
      await tokens.update({ userId: user.id }, { expiresAt: new Date(Date.now() - 1000) });

      // a password-reset token must not verify an email
      const reset = generateToken();
      await tokens.insert({
        userId: user.id,
        type: TokenType.PASSWORD_RESET,
        tokenHash: reset.hash,
        expiresAt: new Date(Date.now() + 3_600_000),
      });

      for (const token of ['never-issued', expired, reset.token]) {
        const res = await verify(token).expect(400);
        expect(res.body).toEqual({ message: 'Invalid or expired token' });
      }

      const stored = await users.findOneByOrFail({ id: user.id });
      expect(stored.emailVerifiedAt).toBeNull();
    });

    it('rejects a missing, empty or extra query', async () => {
      await http().get('/auth/verify-email').expect(400);
      await http().get('/auth/verify-email?token=').expect(400);
      await http().get('/auth/verify-email?token=a&x=1').expect(400);
    });
  });

  describe('POST /auth/send-verification', () => {
    it('requires an access token', async () => {
      await http().post('/auth/send-verification').expect(401);
    });

    it('sends a new link, and only the newest link works', async () => {
      const { token } = await register();
      const first = tokenFromEmail();

      const res = await http().post('/auth/send-verification').set(bearer(token)).expect(202);
      expect(res.body).toEqual({ message: 'Verification email sent' });
      expect(mailer.outbox).toHaveLength(2);
      const second = tokenFromEmail();
      expect(second).not.toBe(first);

      await verify(first).expect(400);
      await verify(second).expect(200);
    });

    it('answers 409 once the email is verified', async () => {
      const { token } = await register();
      await verify(tokenFromEmail()).expect(200);

      const res = await http().post('/auth/send-verification').set(bearer(token)).expect(409);
      expect(res.body).toEqual({ message: 'Email already verified' });
    });
  });

  describe('checkout needs a verified email', () => {
    it('returns 403 until the email is verified', async () => {
      const { token } = await register();

      const blocked = await http().post('/orders').set(bearer(token)).expect(403);
      expect(blocked.body).toEqual({ message: 'Email not verified' });

      await verify(tokenFromEmail()).expect(200);

      // now it gets past the guard and fails for the real reason: nothing in the cart
      const res = await http().post('/orders').set(bearer(token));
      expect(res.status).not.toBe(403);
      expect(res.body.message).toBe('Cart is empty');
    });

    it('answers 401 when the account no longer exists', async () => {
      const { token, user } = await register();
      await users.delete({ id: user.id });

      await http().post('/orders').set(bearer(token)).expect(401);
    });

    it('does not block reading orders or using the cart', async () => {
      const { token } = await register();

      await http().get('/orders').set(bearer(token)).expect(200);
      await http().get('/cart').set(bearer(token)).expect(200);
    });
  });
});
