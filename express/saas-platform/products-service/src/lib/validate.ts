import type { z } from 'zod';
import { badRequest } from './errors.js';

// The largest value a Postgres INTEGER column holds. A bigger number in a query
// is a database error (500), so refuse it as bad input (400) first.
export const MAX_INT = 2_147_483_647;

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);

  if (!result.success) {
    throw badRequest('Validation failed', result.error.issues);
  }

  return result.data;
}

export function parseId(raw: unknown, resource: string): number {
  const id = Number(raw);

  if (!Number.isInteger(id) || id <= 0 || id > MAX_INT) {
    throw badRequest(`Invalid ${resource} ID`);
  }

  return id;
}
