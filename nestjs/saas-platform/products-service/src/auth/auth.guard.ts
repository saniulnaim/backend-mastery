import {
  applyDecorators,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  AuthUnavailableError,
  TokensService,
  type AuthPayload,
  type Role,
} from './tokens.service.js';

export type AuthenticatedRequest = Request & { auth?: AuthPayload };

const ROLES = 'auth:roles';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);

  constructor(
    private readonly tokens: TokensService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const auth = await this.authenticate(req);

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (roles.length > 0 && !roles.includes(auth.role)) {
      throw new ForbiddenException('Forbidden');
    }

    req.auth = auth;
    return true;
  }

  private async authenticate(req: Request): Promise<AuthPayload> {
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Unauthorized');
    }

    try {
      return await this.tokens.verify(token);
    } catch (error) {
      if (error instanceof AuthUnavailableError) {
        this.logger.error(error.message, error.cause);
        throw new ServiceUnavailableException('Auth service unavailable');
      }
      throw new UnauthorizedException('Unauthorized');
    }
  }
}

/** `@Auth()`: a valid token. `@Auth('ADMIN')`: a valid token with one of these roles. */
export const Auth = (...roles: Role[]) =>
  applyDecorators(SetMetadata(ROLES, roles), UseGuards(AuthGuard));
