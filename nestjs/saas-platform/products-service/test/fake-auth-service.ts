import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
  type JWK,
  type JWTPayload,
} from 'jose';
import { TOKEN_AUDIENCE, TOKEN_ISSUER } from '../src/auth/tokens.service.js';

export interface SigningKey {
  privateKey: CryptoKey;
  publicJwk: JWK;
  kid: string;
}

// An RS256 key pair with a kid, as auth-service makes them (RFC 7638 thumbprint).
export async function makeKey(): Promise<SigningKey> {
  const { privateKey, publicKey } = await generateKeyPair('RS256', {
    extractable: true,
  });
  const jwk = await exportJWK(publicKey);
  const kid = await calculateJwkThumbprint(jwk);
  return {
    privateKey,
    kid,
    publicJwk: { ...jwk, kid, alg: 'RS256', use: 'sig' },
  };
}

// Stands in for auth-service in tests: serves a JWKS and signs tokens like it does.
export async function startFakeAuthService() {
  const state = {
    keys: [await makeKey()],
    jwksRequests: 0,
    failing: false,
  };

  const server = createServer((req, res) => {
    if (req.url !== '/.well-known/jwks.json') {
      res.writeHead(404).end();
      return;
    }
    state.jwksRequests++;
    if (state.failing) {
      res.writeHead(500).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ keys: state.keys.map((key) => key.publicJwk) }));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    state,
    jwksUrl: `http://127.0.0.1:${port}/.well-known/jwks.json`,

    // A token as auth-service signs it. Override anything to make a bad one
    // (expiresIn: null leaves exp out).
    sign(
      claims: JWTPayload = {},
      options: {
        key?: SigningKey;
        kid?: string;
        issuer?: string;
        audience?: string;
        expiresIn?: string | number | null;
      } = {},
    ): Promise<string> {
      const key = options.key ?? state.keys[0]!;
      const jwt = new SignJWT({ sub: '1', role: 'CUSTOMER', ...claims })
        .setProtectedHeader({ alg: 'RS256', kid: options.kid ?? key.kid })
        .setIssuer(options.issuer ?? TOKEN_ISSUER)
        .setAudience(options.audience ?? TOKEN_AUDIENCE)
        .setIssuedAt();
      if (options.expiresIn !== null)
        jwt.setExpirationTime(options.expiresIn ?? '15m');
      return jwt.sign(key.privateKey);
    },

    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
