import prisma from '../lib/prisma.js';
import { conflict, notFound } from '../lib/errors.js';

export async function createReview(
  userId: number,
  productId: number,
  data: { rating: number; comment: string },
) {
  const product = await prisma.product.findUnique({ where: { id: productId } });

  if (!product) {
    throw notFound('Product');
  }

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
