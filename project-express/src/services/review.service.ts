import prisma from '../lib/prisma.js';
import { conflict, notFound } from '../lib/errors.js';
import { queryRaw, sql } from '../lib/raw.js';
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

interface RatingRow {
  count: number;
  average: number | null;
  star1: number;
  star2: number;
  star3: number;
  star4: number;
  star5: number;
}

/** Average, count and 1-5 star histogram in a single raw query. */
export async function ratingSummary(productId: number) {
  await assertProductExists(productId);

  const [row] = await queryRaw<RatingRow>(sql`
    SELECT
      COUNT(*)                                       AS count,
      ROUND(AVG(rating), 2)                          AS average,
      COALESCE(SUM(rating = 1), 0)                   AS star1,
      COALESCE(SUM(rating = 2), 0)                   AS star2,
      COALESCE(SUM(rating = 3), 0)                   AS star3,
      COALESCE(SUM(rating = 4), 0)                   AS star4,
      COALESCE(SUM(rating = 5), 0)                   AS star5
    FROM Review
    WHERE productId = ${productId}
  `);

  // an aggregate query always returns one row
  const r = row as RatingRow;

  return {
    productId,
    count: r.count,
    average: r.average,
    distribution: { 1: r.star1, 2: r.star2, 3: r.star3, 4: r.star4, 5: r.star5 },
  };
}
