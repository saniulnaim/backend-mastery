import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { pageMeta, paginate } from '../common/pagination.js';
import { ProductsRepository } from '../products/products.repository.js';
import type { CreateReviewDto, ListReviewsQuery } from './dto/review.dto.js';
import { toReviewListItem, toReviewResponse } from './reviews.mapper.js';
import { ReviewsRepository } from './reviews.repository.js';

@Injectable()
export class ReviewsService {
  constructor(
    private readonly reviews: ReviewsRepository,
    private readonly products: ProductsRepository,
  ) {}

  private async assertProductExists(id: number): Promise<void> {
    if (!(await this.products.exists(id))) {
      throw new NotFoundException('Product not found');
    }
  }

  async create(userId: number, productId: number, dto: CreateReviewDto) {
    await this.assertProductExists(productId);

    // one review per user and product (unique constraint on userId + productId)
    if (await this.reviews.existsForUser(userId, productId)) {
      throw new ConflictException('You have already reviewed this product');
    }

    const review = await this.reviews.create({ userId, productId, ...dto });

    return toReviewResponse(review);
  }

  async ratingSummary(productId: number) {
    await this.assertProductExists(productId);

    const { count, average, stars } = await this.reviews.ratingStats(productId);

    return {
      productId,
      count,
      average,
      distribution: { 1: stars[0], 2: stars[1], 3: stars[2], 4: stars[3], 5: stars[4] },
    };
  }

  async list(productId: number, query: ListReviewsQuery) {
    await this.assertProductExists(productId);

    const { skip, take } = paginate(query.page, query.limit);
    const [rows, total] = await this.reviews.findPageByProduct(
      productId,
      skip,
      take,
    );

    return {
      data: rows.map(toReviewListItem),
      meta: pageMeta(query.page, query.limit, total),
    };
  }
}
