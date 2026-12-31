import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { z } from 'zod';

// The largest value a Postgres INTEGER column holds. A bigger number in a query
// is a database error (500), so refuse it as bad input (400) first.
export const MAX_INT = 2_147_483_647;

/** Trimmed text for a Postgres column or query. Postgres can't store a NUL character: without this check it's a 500. */
export const text = () =>
  z
    .string()
    .trim()
    .refine(
      (value) => !value.includes('\0'),
      'Must not contain a NUL character',
    );

/** `@Param('id', new IdPipe('product'))`. ParseIntPipe would let through 0, negatives and numbers too large for the column. */
export class IdPipe implements PipeTransform<string, number> {
  constructor(private readonly resource: string) {}

  transform(value: string): number {
    const id = Number(value);

    if (!Number.isInteger(id) || id <= 0 || id > MAX_INT) {
      throw new BadRequestException(`Invalid ${this.resource} ID`);
    }

    return id;
  }
}
