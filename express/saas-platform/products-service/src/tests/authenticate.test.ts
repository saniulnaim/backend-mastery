import express from 'express';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { authenticate, currentAuth, requireRole } from '../middlewares/authenticate.js';
import { errorHandler } from '../middlewares/error-handler.js';
import { makeKey, startFakeAuthService } from './fake-auth-service.js';

let auth: Awaited<ReturnType<typeof startFakeAuthService>>;

// A small app with one route per guard, so the middleware is tested on its own.
const app = express();
app.get('/private', authenticate, (_req, res) => {
  res.json(currentAuth(res));
});
app.get('/admin', authenticate, requireRole('ADMIN'), (_req, res) => {
  res.json({ ok: true });
});
app.use(errorHandler);

const get = (path: string, token?: string) => {
  const req = request(app).get(path);
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
};

beforeAll(async () => {
  auth = await startFakeAuthService();
  process.env.AUTH_JWKS_URL = auth.jwksUrl;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await auth.close();
});

describe('a valid token', () => {
  it('lets the request through with the user id and role from the token', async () => {
    const res = await get('/private', await auth.sign({ sub: '42', role: 'CUSTOMER' }));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 42, role: 'CUSTOMER' });
  });

  it('opens admin routes only for admins', async () => {
    const customer = await get('/admin', await auth.sign({ role: 'CUSTOMER' }));
    const admin = await get('/admin', await auth.sign({ role: 'ADMIN' }));

    expect(customer.status).toBe(403);
    expect(admin.status).toBe(200);
  });
});

describe('a missing or bad token gets 401', () => {
  it('no token, or not a Bearer token', async () => {
    expect((await get('/private')).status).toBe(401);
    expect((await request(app).get('/private').set('Authorization', 'Basic abc')).status).toBe(401);
  });

  it('not a JWT at all', async () => {
    expect((await get('/private', 'not-a-token')).status).toBe(401);
  });

  it('payload changed (role raised to ADMIN), old signature kept', async () => {
    const [header, , signature] = (await auth.sign()).split('.');
    const forged = Buffer.from(JSON.stringify({ sub: '1', role: 'ADMIN', iss: 'auth-service', aud: 'saas-platform', exp: 9999999999 })).toString('base64url');

    expect((await get('/admin', `${header}.${forged}.${signature}`)).status).toBe(401);
  });

  it("signed with another key that claims auth-service's kid", async () => {
    const attacker = await makeKey();
    const token = await auth.sign({ role: 'ADMIN' }, { key: attacker, kid: auth.state.keys[0]!.kid });

    expect((await get('/admin', token)).status).toBe(401);
  });

  it('HS256 signed with the public key as the secret (algorithm confusion)', async () => {
    const secret = new TextEncoder().encode(JSON.stringify(auth.state.keys[0]!.publicJwk));
    const token = await new SignJWT({ sub: '1', role: 'ADMIN' })
      .setProtectedHeader({ alg: 'HS256', kid: auth.state.keys[0]!.kid })
      .setIssuer('auth-service')
      .setAudience('saas-platform')
      .setExpirationTime('15m')
      .sign(secret);

    expect((await get('/admin', token)).status).toBe(401);
  });

  it('another issuer or audience, even with the right key', async () => {
    expect((await get('/private', await auth.sign({}, { issuer: 'someone-else' }))).status).toBe(401);
    expect((await get('/private', await auth.sign({}, { audience: 'another-app' }))).status).toBe(401);
  });

  it('expired', async () => {
    const token = await auth.sign({}, { expiresIn: Math.floor(Date.now() / 1000) - 60 });

    expect((await get('/private', token)).status).toBe(401);
  });

  it('no exp, which would make it valid forever', async () => {
    expect((await get('/private', await auth.sign({}, { expiresIn: null }))).status).toBe(401);
  });

  it('verifies but has no usable sub or role', async () => {
    expect((await get('/private', await auth.sign({ role: 'SUPERUSER' }))).status).toBe(401);
    expect((await get('/private', await auth.sign({ sub: 'alice' }))).status).toBe(401);
  });
});

describe('the public keys (JWKS)', () => {
  it('are fetched once and then reused from the cache', async () => {
    const before = auth.state.jwksRequests;

    for (let i = 0; i < 3; i++) {
      expect((await get('/private', await auth.sign())).status).toBe(200);
    }

    expect(auth.state.jwksRequests - before).toBeLessThanOrEqual(1);
  });

  it("are fetched again when a token names a new kid, so a new key pair works without a restart", async () => {
    // Make sure the current key is cached.
    expect((await get('/private', await auth.sign())).status).toBe(200);

    // auth-service gets a new key pair and serves it next to the old one.
    const newKey = await makeKey();
    auth.state.keys.push(newKey);

    // jose waits 30s after a fetch before fetching again for an unknown kid.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31_000);

    const before = auth.state.jwksRequests;
    const res = await get('/private', await auth.sign({}, { key: newKey }));

    expect(res.status).toBe(200);
    expect(auth.state.jwksRequests - before).toBe(1);
  });

  it('answer 503, not 401, when auth-service cannot be reached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    auth.state.failing = true;

    try {
      vi.useFakeTimers({ toFake: ['Date'] });
      // Well past the cooldown of every fetch the tests above made.
      vi.setSystemTime(Date.now() + 5 * 60_000);
      const unknownKey = await makeKey();

      const res = await get('/private', await auth.sign({}, { key: unknownKey }));

      expect(res.status).toBe(503);
      expect(res.body).toEqual({ message: 'Auth service unavailable' });
    } finally {
      auth.state.failing = false;
    }
  });
});
