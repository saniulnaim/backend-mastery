import type { Request, Response } from 'express';
import { parse, parseId } from '../lib/validate.js';
import { currentAuth } from '../middlewares/auth.js';
import * as reviewService from '../services/review.service.js';
import {
  createReviewSchema,
  listReviewsQuerySchema,
} from '../validations/review.validation.js';

export async function list(req: Request, res: Response): Promise<void> {
  const productId = parseId(req.params['id'], 'product');
  const query = parse(listReviewsQuerySchema, req.query);
  res.status(200).json(await reviewService.listReviews(productId, query));
}

export async function summary(req: Request, res: Response): Promise<void> {
  const productId = parseId(req.params['id'], 'product');
  res.status(200).json(await reviewService.ratingSummary(productId));
}

export async function create(req: Request, res: Response): Promise<void> {
  const productId = parseId(req.params['id'], 'product');
  const data = parse(createReviewSchema, req.body);
  res
    .status(201)
    .json(await reviewService.createReview(currentAuth(res).id, productId, data));
}
