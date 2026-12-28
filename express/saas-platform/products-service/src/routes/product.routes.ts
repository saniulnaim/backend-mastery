import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client.js';
import { isForeignKeyViolation, isNotFound, isUniqueViolation } from '../lib/db-errors.js';
import { conflict, notFound } from '../lib/errors.js';
import prisma from '../lib/prisma.js';
import { slugify } from '../lib/slug.js';
import { MAX_INT, parse, parseId } from '../lib/validate.js';
import { authenticate, requireRole } from '../middlewares/authenticate.js';

const productShape = {
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000),
  priceCents: z.number().int().min(0).max(MAX_INT),
  stock: z.number().int().min(0).max(MAX_INT),
  categoryId: z.number().int().positive().max(MAX_INT),
};

const createSchema = z.strictObject({
  ...productShape,
  description: productShape.description.default(''),
});

// No defaults here, so an omitted field is never overwritten.
const updateSchema = z
  .strictObject(productShape)
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field is required',
  });

const listSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(MAX_INT).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().min(1).optional(),
    categoryId: z.coerce.number().int().positive().max(MAX_INT).optional(),
    minPrice: z.coerce.number().int().min(0).max(MAX_INT).optional(),
    maxPrice: z.coerce.number().int().min(0).max(MAX_INT).optional(),
    inStock: z.literal('true').optional(),
    sort: z.enum(['price_asc', 'price_desc', 'newest', 'name']).default('newest'),
  })
  .refine((q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice, {
    message: 'minPrice must be <= maxPrice',
  });

type ListQuery = z.infer<typeof listSchema>;

const orderBy: Record<ListQuery['sort'], Prisma.ProductOrderByWithRelationInput[]> = {
  price_asc: [{ priceCents: 'asc' }, { id: 'asc' }],
  price_desc: [{ priceCents: 'desc' }, { id: 'asc' }],
  newest: [{ createdAt: 'desc' }, { id: 'desc' }],
  name: [{ name: 'asc' }, { id: 'asc' }],
};

const withCategory = { category: { select: { id: true, name: true, slug: true } } } as const;

const admin = [authenticate, requireRole('ADMIN')];

// The first free slug for a name: "red-mug", then "red-mug-2", "red-mug-3"...
async function freeSlug(name: string, exceptId?: number): Promise<string> {
  const base = slugify(name);
  const taken = new Set(
    (
      await prisma.product.findMany({
        where: { slug: { startsWith: base }, ...(exceptId === undefined ? {} : { NOT: { id: exceptId } }) },
        select: { slug: true },
      })
    ).map((product) => product.slug),
  );

  let slug = base;
  for (let n = 2; taken.has(slug); n++) {
    slug = `${base}-${n}`;
  }
  return slug;
}

// Saves with a free slug. If another request takes the same slug in between,
// the unique index refuses it and we pick again, a few times at most.
async function saveWithSlug<T>(name: string, exceptId: number | undefined, save: (slug: string) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await save(await freeSlug(name, exceptId));
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 3) throw error;
    }
  }
}

const fail = (error: unknown): never => {
  // categoryId points to no category.
  if (isForeignKeyViolation(error)) throw notFound('Category');
  if (isNotFound(error)) throw notFound('Product');
  if (isUniqueViolation(error)) throw conflict('Product slug is taken, try again');
  throw error;
};

const router = Router();

router.get('/', async (req, res) => {
  const query = parse(listSchema, req.query);

  const where: Prisma.ProductWhereInput = {
    ...(query.q === undefined
      ? {}
      : {
          OR: [
            { name: { contains: query.q, mode: 'insensitive' } },
            { description: { contains: query.q, mode: 'insensitive' } },
          ],
        }),
    ...(query.categoryId === undefined ? {} : { categoryId: query.categoryId }),
    ...(query.minPrice === undefined && query.maxPrice === undefined
      ? {}
      : {
          priceCents: {
            ...(query.minPrice === undefined ? {} : { gte: query.minPrice }),
            ...(query.maxPrice === undefined ? {} : { lte: query.maxPrice }),
          },
        }),
    ...(query.inStock ? { stock: { gt: 0 } } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.product.findMany({
      where,
      orderBy: orderBy[query.sort],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.product.count({ where }),
  ]);

  res.json({
    data,
    meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
  });
});

router.get('/:id', async (req, res) => {
  const product = await prisma.product.findUnique({
    where: { id: parseId(req.params.id, 'product') },
    include: withCategory,
  });

  if (!product) {
    throw notFound('Product');
  }

  res.json(product);
});

router.post('/', ...admin, async (req, res) => {
  const input = parse(createSchema, req.body);

  const product = await saveWithSlug(input.name, undefined, (slug) =>
    prisma.product.create({ data: { ...input, slug }, include: withCategory }),
  ).catch(fail);

  res.status(201).json(product);
});

router.patch('/:id', ...admin, async (req, res) => {
  const id = parseId(req.params.id, 'product');
  const input = parse(updateSchema, req.body);

  const data: Prisma.ProductUncheckedUpdateInput = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  );

  const update = (slug?: string) =>
    prisma.product.update({ where: { id }, data: slug === undefined ? data : { ...data, slug }, include: withCategory });

  const product = await (input.name === undefined ? update() : saveWithSlug(input.name, id, update)).catch(fail);

  res.json(product);
});

router.delete('/:id', ...admin, async (req, res) => {
  await prisma.product.delete({ where: { id: parseId(req.params.id, 'product') } }).catch(fail);

  res.status(204).send();
});

export default router;
