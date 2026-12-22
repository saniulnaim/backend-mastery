import { createHash, randomBytes } from 'node:crypto';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long each kind of token stays valid. */
export const TOKEN_TTL = {
  refresh: 30 * DAY,
  emailVerify: 24 * HOUR,
  passwordReset: HOUR,
} as const;

/** SHA-256 of a token, as hex. This is what the database stores. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * A new random token. `token` goes to the user (in an email or a response),
 * `hash` goes in the database. The token itself is never stored.
 */
export function generateToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url'); // 256 bits, URL-safe

  return { token, hash: hashToken(token) };
}

/** The moment `ttlMs` milliseconds after `now`. */
export function expiresAt(ttlMs: number, now: Date = new Date()): Date {
  return new Date(now.getTime() + ttlMs);
}

/** True once `expiry` has been reached. */
export function isExpired(expiry: Date, now: Date = new Date()): boolean {
  return expiry.getTime() <= now.getTime();
}
