import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { Repository } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import {
  GoogleVerifier,
  RealGoogleVerifier,
  type GoogleIdentity,
} from '../src/auth/google.js';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter.js';
import { User } from '../src/users/entities/user.entity.js';
import { bearer, createTestApp } from './helpers.js';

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

describe('POST /auth/google (e2e)', () => {
  let app: INestApplication;
  let users: Repository<User>;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GoogleVerifier)
      .useValue(fakeGoogle)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    users = app.get(getRepositoryToken(User));
  });

  afterEach(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const google = (idToken: unknown) => http().post('/auth/google').send({ idToken });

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

    const row = await users.findOneByOrFail({ email: 'gina@example.com' });
    expect(row).toMatchObject({ googleId: 'g-1', passwordHash: null });

    // the issued tokens really work
    await http().get('/auth/me').set(bearer(res.body.token)).expect(200);
    await http().post('/auth/refresh').send({ refreshToken: res.body.refreshToken }).expect(200);
  });

  it('signs the same person in again without creating a second account', async () => {
    const first = await google('ok:g-1:gina@example.com').expect(200);
    const second = await google('ok:g-1:gina@example.com').expect(200);

    expect(second.body.user.id).toBe(first.body.user.id);
    expect(await users.count()).toBe(1);
  });

  it('still finds the account by Google id after the email changed at Google', async () => {
    const first = await google('ok:g-1:gina@example.com').expect(200);
    const again = await google('ok:g-1:gina.new@example.com').expect(200);

    expect(again.body.user.id).toBe(first.body.user.id);
    expect(again.body.user.email).toBe('gina@example.com');
  });

  it('links an existing password account with the same email', async () => {
    const reg = await http()
      .post('/auth/register')
      .send({ email: 'gina@example.com', password: 'password123', name: 'Gina' });

    const res = await google('ok:g-9:gina@example.com').expect(200);

    expect(res.body.user.id).toBe(reg.body.user.id);
    expect(res.body.user.emailVerified).toBe(true); // Google confirmed the address
    expect(await users.count()).toBe(1);

    // the password still works too
    await http()
      .post('/auth/login')
      .send({ email: 'gina@example.com', password: 'password123' })
      .expect(200);
  });

  it('refuses an email that Google has not verified, and creates nothing', async () => {
    const res = await google('ok:g-1:gina@example.com:unverified').expect(401);

    expect(res.body).toEqual({ message: 'Google email is not verified' });
    expect(await users.count()).toBe(0);
  });

  it('does not take over an account already linked to another Google id', async () => {
    await google('ok:g-1:gina@example.com').expect(200);

    const res = await google('ok:g-2:gina@example.com').expect(409);
    expect(res.body).toEqual({ message: 'This email is linked to a different Google account' });
  });

  it('rejects an invalid token with a plain 401', async () => {
    const res = await google('garbage').expect(401);
    expect(res.body).toEqual({ message: 'Invalid Google token' });
  });

  it('rejects bad bodies', async () => {
    const bodies = [
      {},
      { idToken: '' },
      { idToken: 5 },
      { idToken: 'x'.repeat(4097) },
      { idToken: 'a', x: 1 },
    ];

    for (const body of bodies) {
      const res = await http().post('/auth/google').send(body).expect(400);
      expect(res.body.message).toBe('Validation failed');
    }
  });

  it('a Google-only account cannot log in with a password', async () => {
    await google('ok:g-1:gina@example.com').expect(200);

    await http()
      .post('/auth/login')
      .send({ email: 'gina@example.com', password: 'anything123' })
      .expect(401);
  });
});

describe('the real Google verifier (e2e)', () => {
  let app: INestApplication;
  const saved = process.env.GOOGLE_CLIENT_ID;

  beforeEach(async () => {
    app = await createTestApp();
  });

  afterEach(async () => {
    await app.close();
    if (saved === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = saved;
  });

  const google = (idToken: unknown) =>
    request(app.getHttpServer()).post('/auth/google').send({ idToken });

  it('is the default provider', () => {
    expect(app.get(GoogleVerifier)).toBeInstanceOf(RealGoogleVerifier);
  });

  it('answers 503 when GOOGLE_CLIENT_ID is not set', async () => {
    delete process.env.GOOGLE_CLIENT_ID;

    const res = await google('some-token').expect(503);
    expect(res.body).toEqual({ message: 'Google login is not configured' });
  });

  it('rejects a token that Google would not accept (no network needed)', async () => {
    process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';

    // not even a JWT: the library fails before any network call
    const res = await google('this-is-not-a-jwt').expect(401);
    expect(res.body).toEqual({ message: 'Invalid Google token' });
  });
});
