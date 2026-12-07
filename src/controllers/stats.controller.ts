import type { Request, Response } from 'express';
import { parse } from '../lib/validate.js';
import * as statsService from '../services/stats.service.js';
import { salesByDayQuerySchema } from '../validations/stats.validation.js';

export async function salesByDay(req: Request, res: Response): Promise<void> {
  const query = parse(salesByDayQuerySchema, req.query);
  res.status(200).json(await statsService.salesByDay(query));
}
