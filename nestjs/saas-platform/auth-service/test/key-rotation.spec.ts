import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KeysService } from '../src/tokens/keys.service.js';
import { TokensService } from '../src/tokens/tokens.service.js';
import { Role } from '../src/users/user.entity.js';
import { createApp } from './create-app.js';
import { makePair } from './key-pairs.js';

const oldPair = makePair();
const newPair = makePair();

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

interface KeyConfig {
  privateKey?: string;
  privateKeyFile?: string;
  previousPublicKey?: string;
}

const configure = ({
  privateKey,
  privateKeyFile,
  previousPublicKey,
}: KeyConfig) => {
  vi.stubEnv('JWT_PRIVATE_KEY', privateKey);
  vi.stubEnv('JWT_PRIVATE_KEY_FILE', privateKeyFile);
  vi.stubEnv('JWT_PREVIOUS_PUBLIC_KEY', previousPublicKey);
};

/** Starts the app with this config, as a restart of the service would. */
const start = async (config: KeyConfig) => {
  configure(config);
  const app = await createApp();
  cleanups.push(() => app.close());
  const tokens = app.get(TokensService);

  return {
    sign: () => tokens.sign({ id: 7, role: Role.CUSTOMER }),
    accepts: (token: string) => {
      try {
        return tokens.verify(token).id === 7;
      } catch {
        return false;
      }
    },
    jwks: async () =>
      (await request(app.getHttpServer()).get('/.well-known/jwks.json')).body
        .keys as Record<string, string>[],
  };
};

const kidOf = (token: string) =>
  jwt.decode(token, { complete: true })?.header.kid as string;

describe('changing the key pair', () => {
  it('keeps old tokens valid while the previous public key is set, and signs with the new key', async () => {
    const oldToken = (await start({ privateKey: oldPair.privateKey })).sign();

    const service = await start({
      privateKey: newPair.privateKey,
      previousPublicKey: oldPair.publicKey,
    });
    const newToken = service.sign();

    expect(service.accepts(oldToken)).toBe(true);
    expect(service.accepts(newToken)).toBe(true);
    expect(() =>
      jwt.verify(newToken, newPair.publicKey, { algorithms: ['RS256'] }),
    ).not.toThrow();
  });

  it('publishes both public keys, new one first, with no private parts', async () => {
    const oldKid = (
      await (await start({ privateKey: oldPair.privateKey })).jwks()
    )[0]?.['kid'];

    const published = await (
      await start({
        privateKey: newPair.privateKey,
        previousPublicKey: oldPair.publicKey,
      })
    ).jwks();

    expect(published).toHaveLength(2);
    expect(published[0]?.['kid']).not.toBe(oldKid);
    expect(published[1]?.['kid']).toBe(oldKid);
    for (const key of published) {
      expect(Object.keys(key).sort()).toEqual([
        'alg',
        'e',
        'kid',
        'kty',
        'n',
        'use',
      ]);
    }
  });

  it('refuses old tokens once the previous key is removed', async () => {
    const oldToken = (await start({ privateKey: oldPair.privateKey })).sign();

    const service = await start({ privateKey: newPair.privateKey });

    expect(service.accepts(oldToken)).toBe(false);
    expect(await service.jwks()).toHaveLength(1);
  });

  it('refuses a token that names one accepted key but is signed with another', async () => {
    const oldToken = (await start({ privateKey: oldPair.privateKey })).sign();
    const service = await start({
      privateKey: newPair.privateKey,
      previousPublicKey: oldPair.publicKey,
    });
    const { sub, iss, aud } = jwt.decode(oldToken) as jwt.JwtPayload;
    const sign = (privateKey: string) =>
      jwt.sign({ role: 'ADMIN', sub, iss, aud }, privateKey, {
        algorithm: 'RS256',
        keyid: kidOf(oldToken),
      });

    expect(service.accepts(sign(oldPair.privateKey))).toBe(true);
    expect(service.accepts(sign(newPair.privateKey))).toBe(false);
    expect(service.accepts(sign(makePair().privateKey))).toBe(false);
  });

  it('publishes one key if the previous key is the current one', async () => {
    const service = await start({
      privateKey: newPair.privateKey,
      previousPublicKey: newPair.publicKey,
    });

    expect(await service.jwks()).toHaveLength(1);
  });

  it('accepts keys written on one line with \\n, as in an env var', async () => {
    const oneLine = (pem: string) => pem.replaceAll('\n', '\\n');
    const oldToken = (
      await start({ privateKey: oneLine(oldPair.privateKey) })
    ).sign();

    const service = await start({
      privateKey: oneLine(newPair.privateKey),
      previousPublicKey: oneLine(oldPair.publicKey),
    });

    expect(service.accepts(oldToken)).toBe(true);
  });
});

// Nest creates KeysService at startup, so an error here stops the service.
describe('a wrong key setting', () => {
  it.each([
    ['a private key', oldPair.privateKey],
    [
      'a public key followed by a private key',
      oldPair.publicKey + oldPair.privateKey,
    ],
    ['something that is not a key', 'not a key'],
  ])('refuses %s as the previous key, without printing it', (_name, value) => {
    configure({ privateKey: newPair.privateKey, previousPublicKey: value });

    let message = '';
    try {
      new KeysService();
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('must be one public key');
    expect(message).not.toContain(value);
  });

  it('says how to create the private key if there is none', async () => {
    configure({
      privateKeyFile: path.join(tmpdir(), 'no-such-folder', 'private.pem'),
    });

    await expect(createApp()).rejects.toThrow('npm run keys');
  });
});

describe('with the keys in files', () => {
  const script = (name: string) =>
    fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));

  /** A temp folder with the pair `npm run keys` writes. Never the real keys/. */
  const keyFolder = () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'auth-service-keys-'));
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
    const run = (name: string) =>
      execFileSync(process.execPath, [script(name)], {
        cwd: folder,
        stdio: 'pipe',
      });
    run('generate-keys.mjs');
    return {
      privateKeyFile: path.join(folder, 'keys', 'private.pem'),
      previousFile: path.join(folder, 'keys', 'previous-public.pem'),
      rotate: () => run('rotate-keys.mjs'),
    };
  };

  it('keeps old tokens valid after keys:rotate, until previous-public.pem is deleted', async () => {
    const { privateKeyFile, previousFile, rotate } = keyFolder();
    const oldToken = (await start({ privateKeyFile })).sign();

    rotate();
    const rotated = await start({ privateKeyFile });
    const newToken = rotated.sign();

    expect(kidOf(newToken)).not.toBe(kidOf(oldToken));
    expect(rotated.accepts(oldToken)).toBe(true);
    expect(rotated.accepts(newToken)).toBe(true);

    rmSync(previousFile);
    const finished = await start({ privateKeyFile });

    expect(finished.accepts(oldToken)).toBe(false);
    expect(finished.accepts(newToken)).toBe(true);
  });

  it('refuses a second keys:rotate while previous-public.pem is there', async () => {
    const { privateKeyFile, rotate } = keyFolder();
    const oldToken = (await start({ privateKeyFile })).sign();

    rotate();

    expect(rotate).toThrow('still there from the last rotation');
    expect((await start({ privateKeyFile })).accepts(oldToken)).toBe(true);
  });

  it('accepts JWT_PREVIOUS_PUBLIC_KEY too', async () => {
    const oldToken = (await start({ privateKey: oldPair.privateKey })).sign();
    const { privateKeyFile } = keyFolder();

    const service = await start({
      privateKeyFile,
      previousPublicKey: oldPair.publicKey,
    });

    expect(service.accepts(oldToken)).toBe(true);
  });

  it('refuses an empty previous-public.pem instead of ignoring it', () => {
    const { privateKeyFile, previousFile } = keyFolder();
    writeFileSync(previousFile, '');
    configure({ privateKeyFile });

    expect(() => new KeysService()).toThrow('must be one public key');
  });
});
