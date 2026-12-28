import { Prisma } from '../generated/prisma/client.js';

// Let the database decide about duplicates and missing references, instead of
// checking first: two requests at the same moment would both pass a check.

// A unique index refused the row (P2002).
export const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

// A foreign key refused the change (P2003): the row it points to is gone, or
// rows still point to the one being deleted.
export const isForeignKeyViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';

// The row to update or delete doesn't exist (P2025).
export const isNotFound = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
