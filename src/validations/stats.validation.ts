import { z } from 'zod';

const day = z.iso.date(); // YYYY-MM-DD

export const salesByDayQuerySchema = z
  .object({ from: day.optional(), to: day.optional() })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: 'from must be <= to',
  });

export type SalesByDayQuery = z.infer<typeof salesByDayQuerySchema>;

export const topProductsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(10),
    from: day.optional(),
    to: day.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: 'from must be <= to',
  });

export type TopProductsQuery = z.infer<typeof topProductsQuerySchema>;

export const lowStockQuerySchema = z.object({
  threshold: z.coerce.number().int().min(0).max(10_000).default(5),
  category: z.string().trim().min(1).max(100).optional(), // category slug
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type LowStockQuery = z.infer<typeof lowStockQuerySchema>;
