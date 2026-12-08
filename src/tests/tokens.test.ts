import { describe, expect, it } from 'vitest';
import { DevMailer, getMailer, setMailer } from '../lib/mailer';
import {
  TOKEN_TTL,
  expiresAt,
  generateToken,
  hashToken,
  isExpired,
} from '../lib/tokens';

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

describe('DevMailer', () => {
  const email = { to: 'a@example.com', subject: 'Hi', text: 'link: x' };

  it('keeps sent emails in the outbox and finds the last one per recipient', async () => {
    const mailer = new DevMailer(false);

    await mailer.send(email);
    await mailer.send({ ...email, text: 'link: y' });
    await mailer.send({ ...email, to: 'b@example.com' });

    expect(mailer.outbox).toHaveLength(3);
    expect(mailer.lastTo('a@example.com')?.text).toBe('link: y');
    expect(mailer.lastTo('nobody@example.com')).toBeUndefined();

    mailer.clear();
    expect(mailer.outbox).toHaveLength(0);
  });

  it('can be swapped with setMailer', async () => {
    const original = getMailer();
    const fake = new DevMailer(false);

    setMailer(fake);
    await getMailer().send(email);

    expect(fake.outbox).toHaveLength(1);
    setMailer(original);
  });
});
