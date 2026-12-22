import type { Request, Response } from 'express';
import { parse } from '../lib/validate.js';
import { currentAuth } from '../middlewares/auth.js';
import * as authService from '../services/auth.service.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  googleLoginSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailQuerySchema,
} from '../validations/auth.validation.js';

export async function register(req: Request, res: Response): Promise<void> {
  res.status(201).json(await authService.register(parse(registerSchema, req.body)));
}

export async function login(req: Request, res: Response): Promise<void> {
  res.status(200).json(await authService.login(parse(loginSchema, req.body)));
}

export async function refresh(req: Request, res: Response): Promise<void> {
  res.status(200).json(await authService.refresh(parse(refreshSchema, req.body)));
}

export async function logout(req: Request, res: Response): Promise<void> {
  await authService.logout(parse(refreshSchema, req.body));
  res.status(204).end();
}

export async function logoutAll(_req: Request, res: Response): Promise<void> {
  await authService.logoutAll(currentAuth(res).id);
  res.status(204).end();
}

export async function changePassword(req: Request, res: Response): Promise<void> {
  await authService.changePassword(
    currentAuth(res).id,
    parse(changePasswordSchema, req.body),
  );
  res.status(204).end();
}

export async function sendVerification(_req: Request, res: Response): Promise<void> {
  await authService.sendVerification(currentAuth(res).id);
  res.status(202).json({ message: 'Verification email sent' });
}

export async function verifyEmail(req: Request, res: Response): Promise<void> {
  const { token } = parse(verifyEmailQuerySchema, req.query);
  await authService.verifyEmail(token);
  res.status(200).json({ message: 'Email verified' });
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  await authService.forgotPassword(parse(forgotPasswordSchema, req.body));
  res.status(202).json({
    message: 'If that email has an account, a reset link has been sent',
  });
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  await authService.resetPassword(parse(resetPasswordSchema, req.body));
  res.status(204).end();
}

export async function googleLogin(req: Request, res: Response): Promise<void> {
  res.status(200).json(await authService.googleLogin(parse(googleLoginSchema, req.body)));
}

export async function me(_req: Request, res: Response): Promise<void> {
  res.status(200).json(await authService.getProfile(currentAuth(res).id));
}
