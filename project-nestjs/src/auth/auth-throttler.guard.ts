import { HttpException, HttpStatus, Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Limit per IP and route in one window; read on every request so tests can change it. */
export const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const authRateLimitMax = () => Number(process.env.AUTH_RATE_LIMIT_MAX ?? 10);

/**
 * Throttles the routes it is put on. The counter key contains the controller,
 * the handler and the client IP, so every route has its own counter. The parent
 * class has already set the Retry-After header when this runs.
 */
@Injectable()
export class AuthThrottlerGuard extends ThrottlerGuard {
  protected override throwThrottlingException(_context: ExecutionContext): Promise<void> {
    throw new HttpException(
      { message: 'Too many attempts, try again later' },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
