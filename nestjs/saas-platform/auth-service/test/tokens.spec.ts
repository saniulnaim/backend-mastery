import { createPublicKey, createSecretKey, type JsonWebKey } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TokensService } from '../src/tokens/tokens.service.js';
import { Role } from '../src/users/user.entity.js';
import { createApp } from './create-app.js';

const privateKey = process.env.JWT_PRIVATE_KEY as string;
const publicKey = process.env.TEST_JWT_PUBLIC_KEY as string;

let app: NestExpressApplication;
let tokens: TokensService;
let token: string;
let kid: string;

beforeAll(async () => {
  app = await createApp();
  tokens = app.get(TokensService);
  token = tokens.sign({ id: 7, role: Role.CUSTOMER });
  kid = jwt.decode(token, { complete: true })?.header.kid as string;
});

afterAll(async () => {
  await app.close();
});

describe('the JWT', () => {
  it('is RS256, with the user id, role, issuer and audience, for 15 minutes', () => {
    const { header, payload } = jwt.verify(token, publicKey, {
      complete: true,
    }) as jwt.Jwt & {
      payload: jwt.JwtPayload;
    };

    expect(header.alg).toBe('RS256');
    expect(payload).toMatchObject({
      sub: '7',
      role: 'CUSTOMER',
      iss: 'auth-service',
      aud: 'saas-platform',
    });
    expect((payload.exp as number) - (payload.iat as number)).toBe(15 * 60);
    expect(tokens.verify(token)).toEqual({ id: 7, role: 'CUSTOMER' });
  });

  it('is refused if its payload was changed (e.g. role raised to ADMIN)', () => {
    const [header, payload, signature] = token.split('.') as [
      string,
      string,
      string,
    ];
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const forged = Buffer.from(
      JSON.stringify({ ...claims, role: 'ADMIN' }),
    ).toString('base64url');

    expect(() => tokens.verify(`${header}.${forged}.${signature}`)).toThrow(
      'invalid signature',
    );
  });

  // Each one is right in everything but the thing named, so only that check can refuse it.
  const options = {
    issuer: 'auth-service',
    audience: 'saas-platform',
    subject: '7',
    expiresIn: '15m',
  } as const;

  it('is refused if it is HS256, signed with the public key as the secret', () => {
    // jsonwebtoken refuses to sign with a PEM as an HMAC secret, so pass it as a plain secret.
    const secret = createSecretKey(Buffer.from(publicKey));
    const forged = jwt.sign({ role: 'ADMIN' }, secret, {
      ...options,
      algorithm: 'HS256',
      keyid: kid,
    });

    expect(() => tokens.verify(forged)).toThrow('invalid algorithm');
  });

  it.each([
    ['for another audience', { audience: 'other' }, 'jwt audience invalid'],
    ['from another issuer', { issuer: 'other' }, 'jwt issuer invalid'],
    ['expired', { expiresIn: -10 }, 'jwt expired'],
  ])(
    'is refused if it is %s, even with the right key',
    (_name, change, message) => {
      const wrong = jwt.sign({ role: 'ADMIN' }, privateKey, {
        ...options,
        algorithm: 'RS256',
        keyid: kid,
        ...change,
      });

      expect(() => tokens.verify(wrong)).toThrow(message);
    },
  );

  it.each([
    ['no kid', undefined],
    ['an unknown kid', 'nope'],
  ])('is refused with %s', (_name, keyid) => {
    const wrong = jwt.sign({ role: 'ADMIN' }, privateKey, {
      ...options,
      algorithm: 'RS256',
      ...(keyid ? { keyid } : {}),
    });

    expect(() => tokens.verify(wrong)).toThrow('Unknown signing key');
  });

  it('is refused if it is not a JWT at all', () => {
    expect(() => tokens.verify('garbage')).toThrow('Unknown signing key');
  });
});

describe('GET /.well-known/jwks.json', () => {
  it('publishes one RS256 public key, with no private parts', async () => {
    const res = await request(app.getHttpServer()).get(
      '/.well-known/jwks.json',
    );

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.body.keys).toHaveLength(1);
    expect(Object.keys(res.body.keys[0]).sort()).toEqual([
      'alg',
      'e',
      'kid',
      'kty',
      'n',
      'use',
    ]);
    expect(res.body.keys[0]).toMatchObject({
      kty: 'RSA',
      alg: 'RS256',
      use: 'sig',
      kid,
    });
  });

  it('is enough to verify a token (what other services will do)', async () => {
    const { body } = await request(app.getHttpServer()).get(
      '/.well-known/jwks.json',
    );
    const key = createPublicKey({
      key: body.keys[0] as JsonWebKey,
      format: 'jwk',
    });

    expect(() =>
      jwt.verify(token, key, { algorithms: ['RS256'] }),
    ).not.toThrow();
  });
});
