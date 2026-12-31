import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/** `@Body(new ZodPipe(schema))`: the handler gets the parsed value, or the client gets a 400 with the issues. */
export class ZodPipe<S extends z.ZodType> implements PipeTransform<
  unknown,
  z.output<S>
> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value);

    if (!result.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        errors: result.error.issues,
      });
    }

    return result.data;
  }
}
