import { Router } from 'express';
import { authenticate, requireRole } from '../middlewares/auth.js';
import * as products from '../controllers/product.controller.js';
import * as reviews from '../controllers/review.controller.js';

const router = Router();
const admin = [authenticate, requireRole('ADMIN')];

router.get('/', products.list);
router.get('/:id', products.get);
router.get('/:id/reviews', reviews.list);
router.get('/:id/rating-summary', reviews.summary);
router.post('/', ...admin, products.create);
router.post('/:id/reviews', authenticate, reviews.create);
router.patch('/:id', ...admin, products.update);
router.delete('/:id', ...admin, products.remove);

export default router;
