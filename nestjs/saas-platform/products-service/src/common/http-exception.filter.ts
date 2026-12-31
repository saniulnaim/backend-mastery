import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';

/** Every error leaves as `{ message, errors? }`, the shape the Express service uses. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();

    if (!(exception instanceof HttpException)) {
      this.logger.error(
        exception instanceof Error ? exception.stack : String(exception),
      );
      res
        .status(HttpStatus.INTERNAL_SERVER_ERROR)
        .json({ message: 'Internal server error' });
      return;
    }

    const body = exception.getResponse();
    const { message, errors } = (
      typeof body === 'string' ? { message: body } : body
    ) as Record<string, unknown>;

    // Nest keeps body-parser's error as the cause, and body-parser gives
    // malformed JSON this type. Any other 400 (e.g. from ParseIntPipe) keeps
    // its own message.
    if (
      (exception.cause as { type?: unknown } | undefined)?.type ===
      'entity.parse.failed'
    ) {
      res.status(HttpStatus.BAD_REQUEST).json({ message: 'Invalid JSON body' });
      return;
    }

    // Nest's router throws "Cannot GET /x" for a path no controller handles.
    if (
      exception instanceof NotFoundException &&
      /^Cannot [A-Z]+ \//.test(exception.message)
    ) {
      res
        .status(HttpStatus.NOT_FOUND)
        .json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
      return;
    }

    res
      .status(exception.getStatus())
      .json({ message, ...(errors === undefined ? {} : { errors }) });
  }
}
