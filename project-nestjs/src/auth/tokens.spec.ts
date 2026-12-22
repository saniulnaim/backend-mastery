import {
  TOKEN_TTL,
  expiresAt,
  generateToken,
  hashToken,
  isExpired,
} from './tokens.js';

describe('generateToken / hashToken', () => {
  it('returns a URL-safe token and the SHA-256 hash of it', () => {
    const { token, hash } = generateToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes in base64url
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashToken(token));
    expect(hash).not.toContain(token);
  });

  it('never repeats', () => {
    const tokens = new Set(Array.from({ length: 500 }, () => generateToken().token));
    expect(tokens.size).toBe(500);
  });

  it('hashes the same input to the same value, and different inputs differently', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).not.toBe(hashToken('abd'));
    // known SHA-256 test vector
    expect(hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('expiresAt / isExpired', () => {
  const now = new Date('2026-01-01T00:00:00Z');

  it('adds the ttl to the given time', () => {
    expect(expiresAt(TOKEN_TTL.passwordReset, now).toISOString()).toBe(
      '2026-01-01T01:00:00.000Z',
    );
    expect(expiresAt(TOKEN_TTL.emailVerify, now).toISOString()).toBe(
      '2026-01-02T00:00:00.000Z',
    );
    expect(expiresAt(TOKEN_TTL.refresh, now).toISOString()).toBe(
      '2026-01-31T00:00:00.000Z',
    );
  });

  it('is expired at and after the expiry moment, not before', () => {
    const expiry = expiresAt(1000, now);

    expect(isExpired(expiry, new Date(now.getTime() + 999))).toBe(false);
    expect(isExpired(expiry, new Date(now.getTime() + 1000))).toBe(true);
    expect(isExpired(expiry, new Date(now.getTime() + 5000))).toBe(true);
  });
});
