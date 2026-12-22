import type { User } from '../users/entities/user.entity.js';
import type { Review } from './entities/review.entity.js';
import { toReviewListItem, toReviewResponse } from './reviews.mapper.js';

const createdAt = new Date('2026-01-01T00:00:00Z');

const review = (extra: Partial<Review> = {}): Review =>
  ({
    id: 1,
    userId: 7,
    productId: 3,
    rating: 4,
    comment: 'Nice',
    createdAt,
    ...extra,
  }) as Review;

describe('reviews mapper', () => {
  it('toReviewResponse returns only the public fields', () => {
    expect(toReviewResponse(review())).toEqual({
      id: 1,
      productId: 3,
      rating: 4,
      comment: 'Nice',
      createdAt,
    });
  });

  it('toReviewListItem shows the reviewer name and hides user details', () => {
    const user = {
      id: 7,
      name: 'Jane',
      email: 'jane@example.com',
      passwordHash: 'hash',
    } as User;
    const item = toReviewListItem(review({ user }));

    expect(item).toEqual({
      id: 1,
      rating: 4,
      comment: 'Nice',
      createdAt,
      reviewer: 'Jane',
    });
    expect(item).not.toHaveProperty('userId');
  });

  it('toReviewListItem falls back when the user is not loaded', () => {
    expect(toReviewListItem(review()).reviewer).toBe('Unknown');
  });
});
