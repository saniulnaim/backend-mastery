import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity.js';
import type { AuthUser } from './auth-user.js';

/**
 * Lets only users with a verified email through. Use it after `JwtAuthGuard`.
 * The JWT does not carry the verified flag (it would be stale for up to 15
 * minutes), so this reads it from the database.
 */
@Injectable()
export class VerifiedGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user: authUser } = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();

    const user = authUser
      ? await this.dataSource
          .getRepository(User)
          .findOne({ where: { id: authUser.id }, select: { id: true, emailVerifiedAt: true } })
      : null;

    if (!user) {
      throw new UnauthorizedException('Unauthorized');
    }

    if (!user.emailVerifiedAt) {
      throw new ForbiddenException('Email not verified');
    }

    return true;
  }
}
