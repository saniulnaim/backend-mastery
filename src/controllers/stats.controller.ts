import type { Request, Response } from 'express';
import { parse } from '../lib/validate.js';
import * as statsService from '../services/stats.service.js';
import {
  lowStockQuerySchema,
  salesByDayQuerySchema,
  topProductsQuerySchema,
} from '../validations/stats.validation.js';

export async function salesByDay(req: Request, res: Response): Promise<void> {
  const query = parse(salesByDayQuerySchema, req.query);
  res.status(200).json(await statsService.salesByDay(query));
}

export async function topProducts(req: Request, res: Response): Promise<void> {
  const query = parse(topProductsQuerySchema, req.query);
  res.status(200).json(await statsService.topProducts(query));
}

export async function lowStock(req: Request, res: Response): Promise<void> {
  const query = parse(lowStockQuerySchema, req.query);
  res.status(200).json(await statsService.lowStock(query));
}
