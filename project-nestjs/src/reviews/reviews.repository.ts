import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Review } from './entities/review.entity.js';

export interface RatingStats {
  count: number;
  /** null when there are no reviews */
  average: number | null;
  /** reviews per star: index 0 is 1 star, index 4 is 5 stars */
  stars: number[];
}

/**
 * All database access for reviews lives here. The service decides *what*
 * should happen (rules, errors); this class knows *how* to talk to the DB.
 */
@Injectable()
export class ReviewsRepository {
  constructor(
    @InjectRepository(Review) private readonly repo: Repository<Review>,
  ) {}

  existsForUser(userId: number, productId: number): Promise<boolean> {
    return this.repo.existsBy({ userId, productId });
  }

  create(data: Pick<Review, 'userId' | 'productId' | 'rating' | 'comment'>) {
    return this.repo.save(this.repo.create(data));
  }

  async ratingStats(productId: number): Promise<RatingStats> {
    const qb = this.repo
      .createQueryBuilder('r')
      .select('COUNT(*)', 'count')
      .addSelect('ROUND(AVG(r.rating), 2)', 'average')
      .where('r.productId = :productId', { productId });

    for (const star of [1, 2, 3, 4, 5]) {
      qb.addSelect(`COALESCE(SUM(r.rating = ${star}), 0)`, `star${star}`);
    }

    // an aggregate query always returns exactly one row
    const row = await qb.getRawOne<Record<string, unknown>>();

    return {
      count: Number(row?.count ?? 0),
      average: row?.average == null ? null : Number(row.average),
      stars: [1, 2, 3, 4, 5].map((star) => Number(row?.[`star${star}`] ?? 0)),
    };
  }

  /** One page of a product's reviews, newest first, with the reviewer loaded. */
  findPageByProduct(
    productId: number,
    skip: number,
    take: number,
  ): Promise<[Review[], number]> {
    return this.repo.findAndCount({
      where: { productId },
      relations: { user: true },
      order: { createdAt: 'DESC', id: 'DESC' }, // id keeps pages stable
      skip,
      take,
    });
  }
}
