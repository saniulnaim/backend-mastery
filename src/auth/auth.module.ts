import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity.js';
import { ThrottlerModule } from '@nestjs/throttler';
import { ACCESS_TOKEN_TTL, getJwtSecret } from './auth-user.js';
import { AUTH_RATE_LIMIT_WINDOW_MS, AuthThrottlerGuard, authRateLimitMax } from './auth-throttler.guard.js';
import { GoogleVerifier, RealGoogleVerifier } from './google.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { VerificationToken } from './entities/verification-token.entity.js';
import { MailModule } from '../mail/mail.module.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { JwtStrategy } from './jwt.strategy.js';
import { RolesGuard } from './roles.guard.js';
import { VerifiedGuard } from './verified.guard.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, RefreshToken, VerificationToken]),
    MailModule,
    ThrottlerModule.forRoot([{ ttl: AUTH_RATE_LIMIT_WINDOW_MS, limit: authRateLimitMax }]),
    PassportModule,
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: getJwtSecret(),
        signOptions: { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_TTL },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    JwtStrategy,
    JwtAuthGuard,
    RolesGuard,
    VerifiedGuard,
    AuthThrottlerGuard,
    { provide: GoogleVerifier, useClass: RealGoogleVerifier },
  ],
  // other modules guard their routes with JwtAuthGuard + RolesGuard (+ VerifiedGuard);
  // JwtModule lets the socket gateway verify tokens with the same secret
  exports: [JwtAuthGuard, RolesGuard, VerifiedGuard, JwtModule],
})
export class AuthModule {}
