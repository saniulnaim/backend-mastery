import prisma from './prisma.js';
import { Prisma } from '../../generated/prisma/client';

export const sql = Prisma.sql;

/**
 * SQLite returns COUNT/SUM as bigint, which JSON.stringify cannot serialise.
 * Convert to a plain number when it is safe, otherwise keep the exact value
 * as a string.
 */
export function normalize(value: unknown): unknown {
  if (typeof value === 'bigint') {
    return value >= BigInt(Number.MIN_SAFE_INTEGER) &&
      value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  }

  if (Array.isArray(value)) {
    return value.map(normalize);
  }

  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, normalize(v)]),
    );
  }

  return value;
}

/**
 * Run a parameterised raw query and return JSON-safe rows.
 * Always build the query with the `sql` tag so values are sent as bound
 * parameters, never concatenated into the SQL string.
 *
 *   const rows = await queryRaw<{ id: number }>(sql`SELECT id FROM User WHERE email = ${email}`);
 *
 * The row type T is a promise by you, not a check: it is not verified at runtime.
 */
export async function queryRaw<T>(query: Prisma.Sql): Promise<T[]> {
  return normalize(await prisma.$queryRaw<unknown[]>(query)) as T[];
}
