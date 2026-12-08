import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import {
  changePassword,
  login,
  logout,
  logoutAll,
  me,
  refresh,
  register,
  sendVerification,
  verifyEmail,
} from '../controllers/auth.controller.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.post('/logout-all', authenticate, logoutAll);
router.post('/change-password', authenticate, changePassword);
router.post('/send-verification', authenticate, sendVerification);
router.get('/verify-email', verifyEmail);
router.get('/me', authenticate, me);

export default router;
