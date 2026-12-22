import { Router } from 'express';
import { authenticate, requireRole } from '../middlewares/auth.js';
import * as stats from '../controllers/stats.controller.js';

const router = Router();

router.use(authenticate, requireRole('ADMIN'));

router.get('/stats/sales-by-day', stats.salesByDay);
router.get('/stats/top-products', stats.topProducts);
router.get('/stats/low-stock', stats.lowStock);

export default router;
