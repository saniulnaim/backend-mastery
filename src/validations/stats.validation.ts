import { z } from 'zod';

const day = z.iso.date(); // YYYY-MM-DD

export const salesByDayQuerySchema = z
  .object({ from: day.optional(), to: day.optional() })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: 'from must be <= to',
  });

export type SalesByDayQuery = z.infer<typeof salesByDayQuerySchema>;
