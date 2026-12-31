import { QueryFailedError } from 'typeorm';

// Let the database decide about duplicates and missing references, instead of
// checking first: two requests at the same moment would both pass a check.
// Codes: https://www.postgresql.org/docs/current/errcodes-appendix.html

const hasCode = (error: unknown, ...codes: string[]): boolean =>
  error instanceof QueryFailedError && codes.includes(error.driverError.code);

/** A unique constraint refused the row. */
export const isUniqueViolation = (error: unknown) => hasCode(error, '23505');

/**
 * A foreign key refused the change: the row it points to is gone, or rows still
 * point to the one being deleted (23001 for that from Postgres 18 on).
 */
export const isForeignKeyViolation = (error: unknown) =>
  hasCode(error, '23503', '23001');
