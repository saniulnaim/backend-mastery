import { Injectable } from '@nestjs/common';
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';
import { z } from 'zod';

// Must match auth-service's src/tokens/tokens.service.ts.
export const TOKEN_ISSUER = 'auth-service';
export const TOKEN_AUDIENCE = 'saas-platform';

const DEFAULT_JWKS_URL = 'http://localhost:3021/.well-known/jwks.json';

export type Role = 'CUSTOMER' | 'ADMIN';

export interface AuthPayload {
  id: number;
  role: Role;
}

// The claims this service relies on. A token that verifies but lacks them is
// still refused.
const claimsSchema = z.object({
  sub: z.string().regex(/^[1-9]\d*$/),
  role: z.enum(['CUSTOMER', 'ADMIN']),
});

// Errors that mean "this token is no good" (401). Anything else, such as a
// timeout or auth-service being down, means we couldn't check it (503).
const BAD_TOKEN = new Set<string>([
  errors.JWTClaimValidationFailed.code,
  errors.JWTExpired.code,
  errors.JWTInvalid.code,
  errors.JWSInvalid.code,
  errors.JWSSignatureVerificationFailed.code,
  errors.JOSEAlgNotAllowed.code,
  errors.JOSENotSupported.code,
  errors.JWKSNoMatchingKey.code,
  errors.JWKSMultipleMatchingKeys.code,
]);

export class InvalidTokenError extends Error {}
export class AuthUnavailableError extends Error {}

/** Checks the tokens auth-service signs. This service has no users table and can't make tokens. */
@Injectable()
export class TokensService {
  // auth-service's public keys, fetched from its JWKS URL on first use. jose
  // caches them, and fetches again when a token names a kid it hasn't seen
  // (after a 30s cooldown), so a new key pair in auth-service is picked up
  // without restarting this service.
  private readonly authKeys = createRemoteJWKSet(
    new URL(process.env.AUTH_JWKS_URL ?? DEFAULT_JWKS_URL),
  );

  async verify(token: string): Promise<AuthPayload> {
    let payload: unknown;

    try {
      // Pinned like auth-service does: never let the token's header pick the
      // algorithm, and refuse tokens meant for another issuer or audience.
      ({ payload } = await jwtVerify(token, this.authKeys, {
        algorithms: ['RS256'],
        issuer: TOKEN_ISSUER,
        audience: TOKEN_AUDIENCE,
        // jose checks exp only when it is there: without this, a token with no
        // exp would be valid forever.
        requiredClaims: ['exp'],
      }));
    } catch (error) {
      if (error instanceof errors.JOSEError && BAD_TOKEN.has(error.code)) {
        throw new InvalidTokenError(error.message);
      }
      throw new AuthUnavailableError(
        'Could not fetch the public keys from auth-service',
        { cause: error },
      );
    }

    const claims = claimsSchema.safeParse(payload);
    if (!claims.success) {
      throw new InvalidTokenError('Token is missing sub or role');
    }

    return { id: Number(claims.data.sub), role: claims.data.role };
  }
}
