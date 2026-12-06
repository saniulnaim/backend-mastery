import prisma from './prisma.js';
import { Prisma } from '../../generated/prisma/client';

export const sql = Prisma.sql;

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

export async function queryRaw<T>(query: Prisma.Sql): Promise<T[]> {
  return normalize(await prisma.$queryRaw<unknown[]>(query)) as T[];
}
