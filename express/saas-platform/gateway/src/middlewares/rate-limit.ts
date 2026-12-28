import { rateLimit } from 'express-rate-limit';

const WINDOW_MS = 15 * 60 * 1000;

// Counts per client IP, in this process's memory: a restart clears the counts,
// and two gateway instances would count separately (that needs a shared store
// such as Redis).
const limiter = (limit: number, message: string) =>
  rateLimit({
    windowMs: WINDOW_MS,
    limit,
    standardHeaders: 'draft-7', // RateLimit-* headers, and Retry-After on 429
    legacyHeaders: false,
    message: { message },
  });

/** For every forwarded request. */
export const generalRateLimit = (limit: number) =>
  limiter(limit, 'Too many requests, try again later');

/** For login and register: slows down password guessing and mass sign-ups. */
export const authRateLimit = (limit: number) =>
  limiter(limit, 'Too many attempts, try again later');
