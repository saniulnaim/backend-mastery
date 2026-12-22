import { z } from 'zod';
import { paginationShape } from './common.validation.js';

export const createReviewSchema = z.strictObject({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).default(''),
});

export const listReviewsQuerySchema = z.object({ ...paginationShape });

export type ListReviewsQuery = z.infer<typeof listReviewsQuerySchema>;
