import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { authRateLimit } from '../middlewares/rate-limit.js';
import {
  changePassword,
  forgotPassword,
  googleLogin,
  login,
  logout,
  logoutAll,
  me,
  refresh,
  register,
  resetPassword,
  sendVerification,
  verifyEmail,
} from '../controllers/auth.controller.js';

const router = Router();

// Routes an attacker can use to guess passwords or tokens, or to spam emails,
// get a rate limit. Each one has its own counter.
router.post('/register', register);
router.post('/login', authRateLimit(), login);
router.post('/google', authRateLimit(), googleLogin);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.post('/logout-all', authenticate, logoutAll);
router.post('/change-password', authenticate, changePassword);
router.post('/send-verification', authenticate, sendVerification);
router.get('/verify-email', verifyEmail);
router.post('/forgot-password', authRateLimit(), forgotPassword);
router.post('/reset-password', authRateLimit(), resetPassword);
router.get('/me', authenticate, me);

export default router;
