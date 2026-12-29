import { generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const makePair = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

const oldPair = makePair();
const newPair = makePair();

const cleanups: (() => Promise<void>)[] = [];

/** Starts the app again with these keys, as a restart of the service would. */
const restart = async (privateKey: string, previousPublicKey?: string) => {
  vi.stubEnv('JWT_PRIVATE_KEY', privateKey);
  vi.stubEnv('JWT_PREVIOUS_PUBLIC_KEY', previousPublicKey);
  vi.resetModules();
  const { default: app } = await import('../app.js');
  const { default: prisma } = await import('../lib/prisma.js');
  cleanups.push(async () => {
    await prisma.user.deleteMany();
    await prisma.$disconnect();
  });

  return {
    register: async () =>
      (
        await request(app)
          .post('/auth/register')
          .send({ email: 'alice@example.com', password: 'password123', name: 'Alice' })
          .expect(201)
      ).body.token as string,
    login: async () =>
      (
        await request(app)
          .post('/auth/login')
          .send({ email: 'alice@example.com', password: 'password123' })
          .expect(200)
      ).body.token as string,
    me: async (token: string) =>
      (await request(app).get('/auth/me').set('Authorization', `Bearer ${token}`)).status,
    jwks: async () => (await request(app).get('/.well-known/jwks.json')).body.keys as Record<string, string>[],
  };
};

const kidOf = (token: string) => jwt.decode(token, { complete: true })?.header.kid;

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

describe('changing the key pair', () => {
  it('keeps old tokens valid while the previous public key is set', async () => {
    const oldToken = await (await restart(oldPair.privateKey)).register();

    const service = await restart(newPair.privateKey, oldPair.publicKey);

    expect(await service.me(oldToken)).toBe(200);
  });

  it('signs new tokens with the new key only', async () => {
    const oldToken = await (await restart(oldPair.privateKey)).register();

    const service = await restart(newPair.privateKey, oldPair.publicKey);
    const newToken = await service.login();

    expect(kidOf(newToken)).not.toBe(kidOf(oldToken));
    expect(() => jwt.verify(newToken, newPair.publicKey, { algorithms: ['RS256'] })).not.toThrow();
    expect(await service.me(newToken)).toBe(200);
  });

  it('publishes both public keys, new one first, with no private parts', async () => {
    const oldKid = (await (await restart(oldPair.privateKey)).jwks())[0]?.['kid'];

    const published = await (await restart(newPair.privateKey, oldPair.publicKey)).jwks();

    expect(published).toHaveLength(2);
    expect(published[0]?.['kid']).not.toBe(oldKid);
    expect(published[1]?.['kid']).toBe(oldKid);
    for (const key of published) {
      expect(Object.keys(key).sort()).toEqual(['alg', 'e', 'kid', 'kty', 'n', 'use']);
    }
  });

  it('refuses old tokens once the previous key is removed', async () => {
    const oldToken = await (await restart(oldPair.privateKey)).register();

    const service = await restart(newPair.privateKey);

    expect(await service.me(oldToken)).toBe(401);
    expect(await service.jwks()).toHaveLength(1);
  });

  it("refuses a token that names one accepted key but is signed with another", async () => {
    const oldToken = await (await restart(oldPair.privateKey)).register();
    const service = await restart(newPair.privateKey, oldPair.publicKey);
    const { sub, iss, aud } = jwt.decode(oldToken) as jwt.JwtPayload;
    const sign = (privateKey: string) =>
      jwt.sign({ role: 'ADMIN', sub, iss, aud }, privateKey, {
        algorithm: 'RS256',
        keyid: kidOf(oldToken) as string,
      });

    expect(await service.me(sign(oldPair.privateKey))).toBe(200);
    expect(await service.me(sign(makePair().privateKey))).toBe(401);
  });

  it('publishes one key if the previous key is the current one', async () => {
    const service = await restart(newPair.privateKey, newPair.publicKey);

    expect(await service.jwks()).toHaveLength(1);
  });
});
