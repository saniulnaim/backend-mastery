import { rateLimit } from 'express-rate-limit';

/**
 * Limits how often one IP can hit a route. Each call returns its own limiter
 * with its own counter, so hammering /login does not block /forgot-password.
 *
 * The limit is read on every request from AUTH_RATE_LIMIT_MAX (default 10 per
 * 15 minutes) so tests can change it. Counters live in memory: with several
 * server instances you would need a shared store such as Redis.
 */
export function authRateLimit() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: () => Number(process.env.AUTH_RATE_LIMIT_MAX ?? 10),
    standardHeaders: 'draft-7', // RateLimit-* headers, and Retry-After on 429
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ message: 'Too many attempts, try again later' });
    },
  });
}
