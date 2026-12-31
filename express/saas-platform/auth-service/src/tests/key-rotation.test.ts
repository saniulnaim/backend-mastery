import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

interface KeyConfig {
  privateKey?: string;
  privateKeyFile?: string;
  previousPublicKey?: string | undefined;
}

/** Starts the app again with this config, as a restart of the service would. */
const start = async ({ privateKey = '', privateKeyFile = '', previousPublicKey = '' }: KeyConfig) => {
  // Empty rather than unset, so dotenv can't fill them in from a local .env.
  vi.stubEnv('JWT_PRIVATE_KEY', privateKey);
  vi.stubEnv('JWT_PRIVATE_KEY_FILE', privateKeyFile);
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

const restart = (privateKey: string, previousPublicKey?: string) => start({ privateKey, previousPublicKey });

// server.ts calls keys() at startup, so an error here stops the service.
const loadKeys = async () => {
  vi.resetModules();
  return (await import('../lib/keys.js')).keys();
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

describe('the previous key setting', () => {
  it.each([
    ['a private key', oldPair.privateKey],
    ['a public key followed by a private key', oldPair.publicKey + oldPair.privateKey],
    ['something that is not a key', 'not a key'],
  ])('refuses %s, without printing it', async (_name, value) => {
    vi.stubEnv('JWT_PRIVATE_KEY', newPair.privateKey);
    vi.stubEnv('JWT_PREVIOUS_PUBLIC_KEY', value);

    const error = await loadKeys().catch((err: Error) => err);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('must be one public key');
    expect((error as Error).message).not.toContain(value);
  });
});

describe('with the keys in files', () => {
  const script = (name: string) => fileURLToPath(new URL(`../../scripts/${name}`, import.meta.url));

  /** A temp folder with the pair `npm run keys` writes. Never the real keys/. */
  const keyFolder = () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'auth-service-keys-'));
    cleanups.push(async () => rmSync(folder, { recursive: true, force: true }));
    const run = (name: string) => execFileSync(process.execPath, [script(name)], { cwd: folder, stdio: 'pipe' });
    run('generate-keys.mjs');
    return {
      privateKeyFile: path.join(folder, 'keys', 'private.pem'),
      previousFile: path.join(folder, 'keys', 'previous-public.pem'),
      rotate: () => run('rotate-keys.mjs'),
    };
  };

  it('keeps old tokens valid after keys:rotate, until previous-public.pem is deleted', async () => {
    const { privateKeyFile, previousFile, rotate } = keyFolder();
    const oldToken = await (await start({ privateKeyFile })).register();

    rotate();
    const rotated = await start({ privateKeyFile });
    const newToken = await rotated.login();

    expect(kidOf(newToken)).not.toBe(kidOf(oldToken));
    expect(await rotated.me(oldToken)).toBe(200);
    expect(await rotated.me(newToken)).toBe(200);

    rmSync(previousFile);
    const finished = await start({ privateKeyFile });

    expect(await finished.me(oldToken)).toBe(401);
    expect(await finished.me(newToken)).toBe(200);
  });

  it('refuses a second keys:rotate while previous-public.pem is there', async () => {
    const { privateKeyFile, rotate } = keyFolder();
    const oldToken = await (await start({ privateKeyFile })).register();

    rotate();

    expect(rotate).toThrow('still there from the last rotation');
    expect(await (await start({ privateKeyFile })).me(oldToken)).toBe(200);
  });

  it('accepts JWT_PREVIOUS_PUBLIC_KEY too', async () => {
    const oldToken = await (await restart(oldPair.privateKey)).register();
    const { privateKeyFile } = keyFolder();

    const service = await start({ privateKeyFile, previousPublicKey: oldPair.publicKey });

    expect(await service.me(oldToken)).toBe(200);
  });

  it('refuses an empty previous-public.pem instead of ignoring it', async () => {
    const { privateKeyFile, previousFile } = keyFolder();
    writeFileSync(previousFile, '');

    vi.stubEnv('JWT_PRIVATE_KEY', '');
    vi.stubEnv('JWT_PRIVATE_KEY_FILE', privateKeyFile);

    await expect(loadKeys()).rejects.toThrow('must be one public key');
  });
});
