import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { login, me, refresh, register } from '../controllers/auth.controller.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/refresh', refresh);
router.get('/me', authenticate, me);

export default router;
