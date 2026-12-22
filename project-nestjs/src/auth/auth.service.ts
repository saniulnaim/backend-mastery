import {
  BadRequestException,
  ConflictException,
  Logger,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity.js';
import type {
  ChangePasswordDto,
  ForgotPasswordDto,
  GoogleLoginDto,
  ResetPasswordDto,
  LoginDto,
  RefreshDto,
  RegisterDto,
} from './dto/auth.dto.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { VerificationToken, TokenType } from './entities/verification-token.entity.js';
import { Mailer } from '../mail/mailer.js';
import { GoogleVerifier } from './google.js';
import {
  TOKEN_TTL,
  expiresAt,
  generateToken,
  hashToken,
  isExpired,
} from './tokens.js';

const toPublicUser = (user: User) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role,
  emailVerified: user.emailVerifiedAt !== null,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
    @InjectRepository(VerificationToken)
    private readonly verificationTokens: Repository<VerificationToken>,
    private readonly dataSource: DataSource,
    private readonly jwt: JwtService,
    private readonly mailer: Mailer,
    private readonly google: GoogleVerifier,
  ) {}

  async register(dto: RegisterDto) {
    if (await this.users.existsBy({ email: dto.email })) {
      throw new ConflictException('Email already registered');
    }

    const user = await this.users
      .save(
        this.users.create({
          email: dto.email,
          name: dto.name,
          passwordHash: await bcrypt.hash(dto.password, 10),
        }),
      )
      .catch((error: { code?: string }) => {
        // two simultaneous sign-ups can both pass the check above
        if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          throw new ConflictException('Email already registered');
        }
        throw error;
      });

    // best effort: a mail problem must not make registration fail; the user can
    // ask for a new link with POST /auth/send-verification
    await this.sendVerificationEmail(user).catch((error: unknown) =>
      this.logger.error('Could not send verification email', error),
    );

    return this.session(user);
  }

  async login(dto: LoginDto) {
    const user = await this.users.findOneBy({ email: dto.email });
    // a Google-only account has no password, so password login never works for it
    const valid =
      user?.passwordHash != null &&
      (await bcrypt.compare(dto.password, user.passwordHash));

    if (!user || !valid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.session(user);
  }

  async googleLogin(dto: GoogleLoginDto) {
    let identity;

    try {
      identity = await this.google.verify(dto.idToken);
    } catch (error) {
      if (error instanceof HttpException) {
        throw error; // e.g. 503 "not configured"
      }
      throw new UnauthorizedException('Invalid Google token');
    }

    // without this, anyone could claim an address they do not own
    if (!identity.emailVerified) {
      throw new UnauthorizedException('Google email is not verified');
    }

    const byGoogleId = await this.users.findOneBy({ googleId: identity.sub });

    if (byGoogleId) {
      return this.session(byGoogleId);
    }

    const byEmail = await this.users.findOneBy({ email: identity.email });

    if (byEmail) {
      if (byEmail.googleId) {
        throw new ConflictException('This email is linked to a different Google account');
      }

      byEmail.googleId = identity.sub;
      byEmail.emailVerifiedAt ??= new Date();

      return this.session(await this.users.save(byEmail));
    }

    const created = await this.users.save(
      this.users.create({
        email: identity.email,
        name: identity.name,
        googleId: identity.sub,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      }),
    );

    return this.session(created);
  }

  async getProfile(id: number) {
    const user = await this.users.findOneBy({ id });

    if (!user) {
      // the token is valid but the account no longer exists
      throw new UnauthorizedException('Unauthorized');
    }

    return toPublicUser(user);
  }

  async refresh(dto: RefreshDto) {
    const invalid = () => new UnauthorizedException('Invalid refresh token');

    const stored = await this.refreshTokens.findOne({
      where: { tokenHash: hashToken(dto.refreshToken) },
      relations: { user: true },
    });

    if (!stored?.user) {
      throw invalid();
    }

    if (stored.revokedAt) {
      await this.refreshTokens.update(
        { userId: stored.userId, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
      throw invalid();
    }

    if (isExpired(stored.expiresAt)) {
      throw new UnauthorizedException('Refresh token expired');
    }

    const refreshToken = await this.dataSource.transaction(async (manager) => {
      // only one request can flip revokedAt from null; a parallel one gets 0 rows
      const result = await manager.update(
        RefreshToken,
        { id: stored.id, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );

      if (!result.affected) {
        throw invalid();
      }

      return this.issueRefreshToken(stored.userId, manager);
    });

    return {
      user: toPublicUser(stored.user),
      token: await this.signAccessToken(stored.user),
      refreshToken,
    };
  }

  async logout(dto: RefreshDto): Promise<void> {
    await this.refreshTokens.delete({ tokenHash: hashToken(dto.refreshToken) });
  }

  /** Ends every session of the user (all devices). */
  async logoutAll(userId: number): Promise<void> {
    await this.refreshTokens.delete({ userId });
  }

  async changePassword(userId: number, dto: ChangePasswordDto): Promise<void> {
    const user = await this.users.findOneBy({ id: userId });

    if (!user) {
      throw new UnauthorizedException('Unauthorized');
    }

    const valid =
      user.passwordHash !== null &&
      (await bcrypt.compare(dto.currentPassword, user.passwordHash));

    // 400, not 401: a 401 would make clients think their access token expired.
    // An object body, because the global filter treats BadRequestException('text')
    // as a malformed-JSON error.
    if (!valid) {
      throw new BadRequestException({ message: 'Current password is incorrect' });
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, 10);

    await this.dataSource.transaction(async (manager) => {
      await manager.update(User, { id: userId }, { passwordHash });
      await manager.delete(RefreshToken, { userId });
    });
  }

  /**
   * Emails a reset token if the address belongs to a user. The caller always
   * gets the same answer, so this cannot be used to find out who has an account.
   */
  async forgotPassword(dto: ForgotPasswordDto): Promise<void> {
    const user = await this.users.findOneBy({ email: dto.email });

    if (!user) {
      return;
    }

    const token = await this.issueVerificationToken(
      user.id,
      TokenType.PASSWORD_RESET,
      TOKEN_TTL.passwordReset,
    );

    await this.mailer.send({
      to: user.email,
      subject: 'Reset your password',
      text:
        `Hi ${user.name},\n\nSomeone asked to reset your password. To choose a new ` +
        `one, use this token within 1 hour:\n${token}\n\n` +
        `If it was not you, ignore this email: your password has not changed.\n`,
    });
  }

  /**
   * Sets a new password with a token from the reset email. The token works once.
   * All refresh tokens are deleted, so every old session ends. Opening the email
   * proves the address is the user's, so it also counts as verified.
   */
  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const invalid = () =>
      new BadRequestException({ message: 'Invalid or expired token' });

    const stored = await this.verificationTokens.findOneBy({
      tokenHash: hashToken(dto.token),
    });

    if (
      !stored ||
      stored.type !== TokenType.PASSWORD_RESET ||
      stored.usedAt ||
      isExpired(stored.expiresAt)
    ) {
      throw invalid();
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, 10);

    await this.dataSource.transaction(async (manager) => {
      // only one request can flip usedAt from null; a parallel one gets 0 rows
      const result = await manager.update(
        VerificationToken,
        { id: stored.id, usedAt: IsNull() },
        { usedAt: new Date() },
      );

      if (!result.affected) {
        throw invalid();
      }

      await manager.update(User, { id: stored.userId }, { passwordHash });
      await manager.update(
        User,
        { id: stored.userId, emailVerifiedAt: IsNull() },
        { emailVerifiedAt: new Date() },
      );
      await manager.delete(RefreshToken, { userId: stored.userId });
    });
  }

  /** Sends a fresh verification link to the logged-in user. */
  async sendVerification(userId: number): Promise<void> {
    const user = await this.users.findOneBy({ id: userId });

    if (!user) {
      throw new UnauthorizedException('Unauthorized');
    }

    if (user.emailVerifiedAt) {
      throw new ConflictException('Email already verified');
    }

    await this.sendVerificationEmail(user);
  }

  /**
   * Marks the email as verified. An unknown, used or expired token all give the
   * same 400, so the response does not say which one it was.
   */
  async verifyEmail(token: string): Promise<void> {
    const invalid = () =>
      new BadRequestException({ message: 'Invalid or expired token' });

    const stored = await this.verificationTokens.findOneBy({
      tokenHash: hashToken(token),
    });

    if (
      !stored ||
      stored.type !== TokenType.EMAIL_VERIFY ||
      stored.usedAt ||
      isExpired(stored.expiresAt)
    ) {
      throw invalid();
    }

    await this.dataSource.transaction(async (manager) => {
      // only one request can flip usedAt from null; a parallel one gets 0 rows
      const result = await manager.update(
        VerificationToken,
        { id: stored.id, usedAt: IsNull() },
        { usedAt: new Date() },
      );

      if (!result.affected) {
        throw invalid();
      }

      await manager.update(
        User,
        { id: stored.userId, emailVerifiedAt: IsNull() },
        { emailVerifiedAt: new Date() },
      );
    });
  }

  /**
   * Creates a single-use token of the given type and returns the plain token
   * once (it goes into an email). Older unused tokens of the same type are
   * deleted, so only the newest link works.
   */
  private async issueVerificationToken(
    userId: number,
    type: TokenType,
    ttlMs: number,
  ): Promise<string> {
    const { token, hash } = generateToken();

    await this.dataSource.transaction(async (manager) => {
      await manager.delete(VerificationToken, { userId, type, usedAt: IsNull() });
      await manager.insert(VerificationToken, {
        userId,
        type,
        tokenHash: hash,
        expiresAt: expiresAt(ttlMs),
      });
    });

    return token;
  }

  private async sendVerificationEmail(user: User): Promise<void> {
    const token = await this.issueVerificationToken(
      user.id,
      TokenType.EMAIL_VERIFY,
      TOKEN_TTL.emailVerify,
    );
    const appUrl = process.env.APP_URL ?? 'http://localhost:3000';

    await this.mailer.send({
      to: user.email,
      subject: 'Verify your email address',
      text:
        `Hi ${user.name},\n\nConfirm your email address by opening this link ` +
        `(valid for 24 hours):\n${appUrl}/auth/verify-email?token=${token}\n`,
    });
  }

  /** Stores a new refresh token (hash only) and returns the plain token once. */
  private async issueRefreshToken(
    userId: number,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<string> {
    const { token, hash } = generateToken();

    await manager.insert(RefreshToken, {
      userId,
      tokenHash: hash,
      expiresAt: expiresAt(TOKEN_TTL.refresh),
    });

    return token;
  }

  private signAccessToken(user: User) {
    return this.jwt.signAsync({ role: user.role }, { subject: String(user.id) });
  }

  /** Access token + refresh token for a user. */
  private async session(user: User) {
    return {
      user: toPublicUser(user),
      token: await this.signAccessToken(user),
      refreshToken: await this.issueRefreshToken(user.id),
    };
  }
}
