import { z } from 'zod';

export const registerSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8).max(72),
  name: z.string().trim().min(1).max(100),
});

export const loginSchema = z.strictObject({
  email: z.string().trim().toLowerCase().min(1),
  password: z.string().min(1),
});

export const refreshSchema = z.strictObject({
  refreshToken: z.string().min(1).max(200),
});

export type RefreshDto = z.infer<typeof refreshSchema>;
export type RegisterDto = z.infer<typeof registerSchema>;
export type LoginDto = z.infer<typeof loginSchema>;

export const changePasswordSchema = z
  .strictObject({
    currentPassword: z.string().min(1).max(72),
    newPassword: z.string().min(8).max(72),
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    message: 'New password must be different',
    path: ['newPassword'],
  });

export type ChangePasswordDto = z.infer<typeof changePasswordSchema>;

export const verifyEmailQuerySchema = z.strictObject({
  token: z.string().min(1).max(200),
});

export type VerifyEmailQuery = z.infer<typeof verifyEmailQuerySchema>;

export const forgotPasswordSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email()),
});

export const resetPasswordSchema = z.strictObject({
  token: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(72),
});

export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>;

export const googleLoginSchema = z.strictObject({
  idToken: z.string().min(1).max(4096),
});

export type GoogleLoginDto = z.infer<typeof googleLoginSchema>;
