import type { Review } from './entities/review.entity.js';

/** Response of POST /products/:id/reviews. */
export function toReviewResponse(review: Review) {
  return {
    id: review.id,
    productId: review.productId,
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt,
  };
}

/** One item of GET /products/:id/reviews. Needs `review.user` loaded. */
export function toReviewListItem(review: Review) {
  return {
    id: review.id,
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt,
    reviewer: review.user?.name ?? 'Unknown',
  };
}
