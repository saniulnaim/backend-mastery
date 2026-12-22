import {
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { ZodBody, ZodQuery } from '../common/docs/zod-params.js';
import type { AuthUser } from './auth-user.js';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './current-user.decorator.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  googleLoginSchema,
  resetPasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  type ChangePasswordDto,
  type ForgotPasswordDto,
  type GoogleLoginDto,
  type ResetPasswordDto,
  type LoginDto,
  type RefreshDto,
  type RegisterDto,
  type VerifyEmailQuery,
  verifyEmailQuerySchema,
} from './dto/auth.dto.js';
import { AuthThrottlerGuard } from './auth-throttler.guard.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  register(@ZodBody(registerSchema) dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @UseGuards(AuthThrottlerGuard)
  @HttpCode(200)
  login(@ZodBody(loginSchema) dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('google')
  @HttpCode(200)
  @UseGuards(AuthThrottlerGuard)
  google(@ZodBody(googleLoginSchema) dto: GoogleLoginDto) {
    return this.authService.googleLogin(dto);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@ZodBody(refreshSchema) dto: RefreshDto) {
    return this.authService.refresh(dto);
  }

  @Post('logout')
  @HttpCode(204)
  logout(@ZodBody(refreshSchema) dto: RefreshDto) {
    return this.authService.logout(dto);
  }

  @Post('logout-all')
  @HttpCode(204)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  logoutAll(@CurrentUser() user: AuthUser) {
    return this.authService.logoutAll(user.id);
  }

  @Post('change-password')
  @HttpCode(204)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  changePassword(
    @CurrentUser() user: AuthUser,
    @ZodBody(changePasswordSchema) dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(user.id, dto);
  }

  @Post('send-verification')
  @HttpCode(202)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  async sendVerification(@CurrentUser() user: AuthUser) {
    await this.authService.sendVerification(user.id);
    return { message: 'Verification email sent' };
  }

  @Get('verify-email')
  async verifyEmail(@ZodQuery(verifyEmailQuerySchema) query: VerifyEmailQuery) {
    await this.authService.verifyEmail(query.token);
    return { message: 'Email verified' };
  }

  @Post('forgot-password')
  @UseGuards(AuthThrottlerGuard)
  @HttpCode(202)
  async forgotPassword(@ZodBody(forgotPasswordSchema) dto: ForgotPasswordDto) {
    await this.authService.forgotPassword(dto);
    return { message: 'If that email has an account, a reset link has been sent' };
  }

  @Post('reset-password')
  @UseGuards(AuthThrottlerGuard)
  @HttpCode(204)
  resetPassword(@ZodBody(resetPasswordSchema) dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthUser) {
    return this.authService.getProfile(user.id);
  }
}
