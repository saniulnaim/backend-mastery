import { Injectable } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import type { Role } from '../users/user.entity.js';
import { KeysService } from './keys.service.js';

export const ACCESS_TOKEN_TTL = '15m';

// Every service that accepts these tokens checks both, so a token signed for
// some other system (even with the same key) is refused.
export const TOKEN_ISSUER = 'auth-service';
export const TOKEN_AUDIENCE = 'saas-platform';

export interface AuthPayload {
  id: number;
  role: Role;
}

@Injectable()
export class TokensService {
  constructor(private readonly keys: KeysService) {}

  sign(payload: AuthPayload): string {
    return jwt.sign({ role: payload.role }, this.keys.privateKey, {
      algorithm: 'RS256',
      keyid: this.keys.kid,
      subject: String(payload.id),
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
      expiresIn: ACCESS_TOKEN_TTL,
    });
  }

  /** Throws if the token is not one of ours, or no longer valid. */
  verify(token: string): AuthPayload {
    // The header only picks one of our own keys, and is untrusted until verify()
    // has checked the signature with that key.
    const kid = jwt.decode(token, { complete: true })?.header.kid;
    const key = kid === undefined ? undefined : this.keys.accepted.get(kid);
    if (!key) {
      throw new Error('Unknown signing key');
    }

    // algorithms is pinned: never let the token's own header pick the algorithm.
    const decoded = jwt.verify(token, key.publicKey, {
      algorithms: ['RS256'],
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
    });

    if (typeof decoded === 'string' || !decoded.sub) {
      throw new Error('Malformed token');
    }

    return { id: Number(decoded.sub), role: decoded['role'] as Role };
  }
}
