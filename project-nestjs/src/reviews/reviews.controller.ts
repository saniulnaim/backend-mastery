import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { AuthUser } from '../auth/auth-user.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ZodBody, ZodQuery } from '../common/docs/zod-params.js';
import { idPipe } from '../common/pipes/id.pipe.js';
import {
  createReviewSchema,
  listReviewsQuerySchema,
  type CreateReviewDto,
  type ListReviewsQuery,
} from './dto/review.dto.js';
import { ReviewsService } from './reviews.service.js';

@Controller('products/:id')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get('rating-summary')
  ratingSummary(@Param('id', idPipe('product')) productId: number) {
    return this.reviewsService.ratingSummary(productId);
  }

  @Get('reviews')
  list(
    @Param('id', idPipe('product')) productId: number,
    @ZodQuery(listReviewsQuerySchema) query: ListReviewsQuery,
  ) {
    return this.reviewsService.list(productId, query);
  }

  @Post('reviews')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  create(
    @CurrentUser() user: AuthUser,
    @Param('id', idPipe('product')) productId: number,
    @ZodBody(createReviewSchema) dto: CreateReviewDto,
  ) {
    return this.reviewsService.create(user.id, productId, dto);
  }
}
