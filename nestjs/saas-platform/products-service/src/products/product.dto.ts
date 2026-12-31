import { z } from 'zod';
import { MAX_INT, text } from '../common/validation.js';

const productShape = {
  name: text().min(1).max(120),
  description: text().max(2000),
  priceCents: z.number().int().min(0).max(MAX_INT),
  stock: z.number().int().min(0).max(MAX_INT),
  categoryId: z.number().int().positive().max(MAX_INT),
};

export const createProductSchema = z.strictObject({
  ...productShape,
  description: productShape.description.default(''),
});
export type CreateProductDto = z.output<typeof createProductSchema>;

// No defaults here, so an omitted field is never overwritten.
export const updateProductSchema = z
  .strictObject(productShape)
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field is required',
  });
export type UpdateProductDto = z.output<typeof updateProductSchema>;

export const listProductsSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(MAX_INT).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    q: text().min(1).optional(),
    categoryId: z.coerce.number().int().positive().max(MAX_INT).optional(),
    minPrice: z.coerce.number().int().min(0).max(MAX_INT).optional(),
    maxPrice: z.coerce.number().int().min(0).max(MAX_INT).optional(),
    inStock: z.literal('true').optional(),
    sort: z
      .enum(['price_asc', 'price_desc', 'newest', 'name'])
      .default('newest'),
  })
  .refine(
    (q) =>
      q.minPrice === undefined ||
      q.maxPrice === undefined ||
      q.minPrice <= q.maxPrice,
    {
      message: 'minPrice must be <= maxPrice',
    },
  );
export type ListProductsDto = z.output<typeof listProductsSchema>;
