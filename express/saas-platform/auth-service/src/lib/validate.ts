import { z } from 'zod';
import { badRequest } from './errors.js';

/** Trimmed text for a Postgres column or query. Postgres can't store a NUL character: without this check it's a 500. */
export const text = () =>
  z.string().trim().refine((value) => !value.includes('\0'), 'Must not contain a NUL character');

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);

  if (!result.success) {
    throw badRequest('Validation failed', result.error.issues);
  }

  return result.data;
}
