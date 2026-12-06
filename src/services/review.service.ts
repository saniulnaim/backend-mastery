import prisma from '../lib/prisma.js';
import { conflict, notFound } from '../lib/errors.js';
import { pageMeta, paginate } from '../validations/common.validation.js';
import type { ListReviewsQuery } from '../validations/review.validation.js';

async function assertProductExists(id: number) {
  if (!(await prisma.product.findUnique({ where: { id } }))) {
    throw notFound('Product');
  }
}

export async function listReviews(productId: number, query: ListReviewsQuery) {
  await assertProductExists(productId);

  const where = { productId };

  const [data, total] = await Promise.all([
    prisma.review.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        // only the reviewer's name: never expose email or passwordHash
        user: { select: { name: true } },
      },
      ...paginate(query.page, query.limit),
    }),
    prisma.review.count({ where }),
  ]);

  return { data, meta: pageMeta(query.page, query.limit, total) };
}

export async function createReview(
  userId: number,
  productId: number,
  data: { rating: number; comment: string },
) {
  await assertProductExists(productId);

  // one review per user and product (@@unique([userId, productId]))
  const existing = await prisma.review.findUnique({
    where: { userId_productId: { userId, productId } },
  });

  if (existing) {
    throw conflict('You have already reviewed this product');
  }

  return prisma.review.create({
    data: { userId, productId, ...data },
    select: { id: true, productId: true, rating: true, comment: true, createdAt: true },
  });
}
