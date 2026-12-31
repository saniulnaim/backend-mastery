import {
  BadRequestException,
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
    const { message, errors, error } = (
      typeof body === 'string' ? { message: body } : body
    ) as Record<string, unknown>;

    // Nest turns a JSON parse error into new BadRequestException(<parser message>),
    // the only 400 here with Nest's default `error` field: our own are thrown
    // as { message, errors? } objects.
    if (exception instanceof BadRequestException && error === 'Bad Request') {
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
