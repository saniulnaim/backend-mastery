import { z } from 'zod';

// Postgres can't store a NUL character in text: refuse it here, or the query
// fails with a 500.
const noNul = (value: string) => !value.includes('\0');
const NO_NUL = 'Must not contain a NUL character';

export const registerSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8).max(72),
  name: z.string().trim().min(1).max(100).refine(noNul, NO_NUL),
});
export type RegisterDto = z.output<typeof registerSchema>;

export const loginSchema = z.strictObject({
  email: z.string().trim().toLowerCase().min(1).refine(noNul, NO_NUL),
  password: z.string().min(1),
});
export type LoginDto = z.output<typeof loginSchema>;
