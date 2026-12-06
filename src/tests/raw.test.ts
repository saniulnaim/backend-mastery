import { afterAll, describe, expect, it } from 'vitest';
import prisma from '../lib/prisma';
import { normalize, queryRaw, sql } from '../lib/raw';

afterAll(() => prisma.$disconnect());

describe('normalize', () => {
  it('turns safe bigints into numbers, deeply', () => {
    expect(normalize({ n: 5n, rows: [{ s: 10n }], t: 'x', z: null })).toEqual({
      n: 5,
      rows: [{ s: 10 }],
      t: 'x',
      z: null,
    });
  });

  it('keeps unsafe bigints exact as strings', () => {
    expect(normalize(2n ** 70n)).toBe('1180591620717411303424');
  });

  it('leaves dates untouched', () => {
    const d = new Date();
    expect(normalize(d)).toBe(d);
  });
});

describe('queryRaw', () => {
  it('returns JSON-safe rows for COUNT/SUM', async () => {
    const rows = await queryRaw<{ n: number; s: number | null }>(
      sql`SELECT COUNT(*) AS n, SUM(1) AS s FROM (SELECT 1 UNION ALL SELECT 2)`,
    );

    expect(rows).toEqual([{ n: 2, s: 2 }]);
    expect(() => JSON.stringify(rows)).not.toThrow();
  });

  it('binds values as parameters', async () => {
    const rows = await queryRaw<{ v: string }>(sql`SELECT ${"x'; DROP TABLE User; --"} AS v`);
    expect(rows).toEqual([{ v: "x'; DROP TABLE User; --" }]);
  });
});
