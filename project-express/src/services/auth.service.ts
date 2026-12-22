import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma.js';
import { signToken } from '../lib/auth.js';
import { HttpError, badRequest, conflict, unauthorized } from '../lib/errors.js';
import { getGoogleVerifier } from '../lib/google.js';
import { getMailer } from '../lib/mailer.js';
import {
  TOKEN_TTL,
  expiresAt,
  generateToken,
  hashToken,
  isExpired,
} from '../lib/tokens.js';
import type { TokenType, User } from '../../generated/prisma/client';
import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  GoogleLoginInput,
  LoginInput,
  RefreshInput,
  RegisterInput,
  ResetPasswordInput,
} from '../validations/auth.validation.js';

const publicUser = (user: User) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role,
  emailVerified: user.emailVerifiedAt !== null,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

/**
 * Creates a single-use token of the given type for the user and returns the
 * plain token once (it goes into an email). Older unused tokens of the same
 * type are deleted, so only the newest link works.
 */
async function issueVerificationToken(
  userId: number,
  type: TokenType,
  ttlMs: number,
): Promise<string> {
  const { token, hash } = generateToken();

  await prisma.$transaction([
    prisma.verificationToken.deleteMany({ where: { userId, type, usedAt: null } }),
    prisma.verificationToken.create({
      data: { userId, type, tokenHash: hash, expiresAt: expiresAt(ttlMs) },
    }),
  ]);

  return token;
}

const appUrl = () => process.env.APP_URL ?? 'http://localhost:3000';

async function sendVerificationEmail(user: User): Promise<void> {
  const token = await issueVerificationToken(
    user.id,
    'EMAIL_VERIFY',
    TOKEN_TTL.emailVerify,
  );

  await getMailer().send({
    to: user.email,
    subject: 'Verify your email address',
    text:
      `Hi ${user.name},\n\nConfirm your email address by opening this link ` +
      `(valid for 24 hours):\n${appUrl()}/auth/verify-email?token=${token}\n`,
  });
}

/** Stores a new refresh token (hash only) and returns the plain token once. */
async function issueRefreshToken(
  userId: number,
  db: Pick<typeof prisma, 'refreshToken'> = prisma,
): Promise<string> {
  const { token, hash } = generateToken();

  await db.refreshToken.create({
    data: {
      userId,
      tokenHash: hash,
      expiresAt: expiresAt(TOKEN_TTL.refresh),
    },
  });

  return token;
}

/** Access token + refresh token for a user. */
async function session(user: User) {
  return {
    user: publicUser(user),
    token: signToken({ id: user.id, role: user.role }),
    refreshToken: await issueRefreshToken(user.id),
  };
}

export async function register(input: RegisterInput) {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (existing) {
    throw conflict('Email already registered');
  }

  const user = await prisma.user.create({
    data: {
      email: input.email,
      name: input.name,
      passwordHash: await bcrypt.hash(input.password, 10),
    },
  });

  // best effort: a mail problem must not make registration fail; the user can
  // ask for a new link with POST /auth/send-verification
  await sendVerificationEmail(user).catch((error: unknown) =>
    console.error('Could not send verification email', error),
  );

  return session(user);
}

/** Sends a fresh verification link to the logged-in user. */
export async function sendVerification(userId: number): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });

  if (!user) {
    throw unauthorized();
  }

  if (user.emailVerifiedAt) {
    throw conflict('Email already verified');
  }

  await sendVerificationEmail(user);
}

/**
 * Marks the email as verified. An unknown, used or expired token all give the
 * same 400, so the response does not say which one it was.
 */
export async function verifyEmail(token: string): Promise<void> {
  const invalid = () => badRequest('Invalid or expired token');

  const stored = await prisma.verificationToken.findUnique({
    where: { tokenHash: hashToken(token) },
  });

  if (
    !stored ||
    stored.type !== 'EMAIL_VERIFY' ||
    stored.usedAt ||
    isExpired(stored.expiresAt)
  ) {
    throw invalid();
  }

  await prisma.$transaction(async (tx) => {
    // only one request can flip usedAt from null; a parallel one gets count 0
    const { count } = await tx.verificationToken.updateMany({
      where: { id: stored.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    if (count === 0) {
      throw invalid();
    }

    await tx.user.updateMany({
      where: { id: stored.userId, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
  });
}

export async function refresh(input: RefreshInput) {
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(input.refreshToken) },
    include: { user: true },
  });

  if (!stored) {
    throw unauthorized('Invalid refresh token');
  }

  if (stored.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { userId: stored.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw unauthorized('Invalid refresh token');
  }

  if (isExpired(stored.expiresAt)) {
    throw unauthorized('Refresh token expired');
  }

  const refreshToken = await prisma.$transaction(async (tx) => {
    // only one request can flip revokedAt from null; a parallel one gets count 0
    const { count } = await tx.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (count === 0) {
      throw unauthorized('Invalid refresh token');
    }

    return issueRefreshToken(stored.userId, tx);
  });

  return {
    user: publicUser(stored.user),
    token: signToken({ id: stored.user.id, role: stored.user.role }),
    refreshToken,
  };
}

/**
 * Signs in with a Google ID token. The user is found by Google id; failing
 * that, an existing account with the same email is linked (Google has confirmed
 * the address, so this is safe); failing that, a new account is created.
 */
export async function googleLogin(input: GoogleLoginInput) {
  let identity;

  try {
    identity = await getGoogleVerifier().verify(input.idToken);
  } catch (error) {
    if (error instanceof HttpError) {
      throw error; // e.g. 503 "not configured"
    }
    throw unauthorized('Invalid Google token');
  }

  // without this, anyone could claim an address they do not own
  if (!identity.emailVerified) {
    throw unauthorized('Google email is not verified');
  }

  const byGoogleId = await prisma.user.findUnique({ where: { googleId: identity.sub } });

  if (byGoogleId) {
    return session(byGoogleId);
  }

  const byEmail = await prisma.user.findUnique({ where: { email: identity.email } });

  if (byEmail) {
    if (byEmail.googleId) {
      throw conflict('This email is linked to a different Google account');
    }

    const linked = await prisma.user.update({
      where: { id: byEmail.id },
      data: { googleId: identity.sub, emailVerifiedAt: byEmail.emailVerifiedAt ?? new Date() },
    });

    return session(linked);
  }

  const created = await prisma.user.create({
    data: {
      email: identity.email,
      name: identity.name,
      googleId: identity.sub,
      passwordHash: null,
      emailVerifiedAt: new Date(),
    },
  });

  return session(created);
}

export async function login(input: LoginInput) {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  // a Google-only account has no password, so password login never works for it
  const valid =
    user?.passwordHash != null &&
    (await bcrypt.compare(input.password, user.passwordHash));

  if (!user || !valid) {
    throw unauthorized('Invalid email or password');
  }

  return session(user);
}

export async function logout(input: RefreshInput): Promise<void> {
  await prisma.refreshToken.deleteMany({
    where: { tokenHash: hashToken(input.refreshToken) },
  });
}

/** Deletes every refresh token of the user (all devices). */
export async function logoutAll(userId: number): Promise<void> {
  await prisma.refreshToken.deleteMany({ where: { userId } });
}

export async function changePassword(
  userId: number,
  input: ChangePasswordInput,
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });

  if (!user) {
    throw unauthorized();
  }

  const valid =
    user.passwordHash !== null &&
    (await bcrypt.compare(input.currentPassword, user.passwordHash));

  // 400, not 401: a 401 would make clients think their access token expired
  if (!valid) {
    throw badRequest('Current password is incorrect');
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(input.newPassword, 10) },
    }),
    prisma.refreshToken.deleteMany({ where: { userId } }),
  ]);
}

/**
 * Emails a reset link if the address belongs to a user. The caller always gets
 * the same answer, so this cannot be used to find out who has an account.
 */
export async function forgotPassword(input: ForgotPasswordInput): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: input.email } });

  if (!user) {
    return;
  }

  const token = await issueVerificationToken(
    user.id,
    'PASSWORD_RESET',
    TOKEN_TTL.passwordReset,
  );

  await getMailer().send({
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
export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  const invalid = () => badRequest('Invalid or expired token');

  const stored = await prisma.verificationToken.findUnique({
    where: { tokenHash: hashToken(input.token) },
  });

  if (
    !stored ||
    stored.type !== 'PASSWORD_RESET' ||
    stored.usedAt ||
    isExpired(stored.expiresAt)
  ) {
    throw invalid();
  }

  const passwordHash = await bcrypt.hash(input.newPassword, 10);

  await prisma.$transaction(async (tx) => {
    // only one request can flip usedAt from null; a parallel one gets count 0
    const { count } = await tx.verificationToken.updateMany({
      where: { id: stored.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    if (count === 0) {
      throw invalid();
    }

    await tx.user.update({
      where: { id: stored.userId },
      data: { passwordHash },
    });
    await tx.user.updateMany({
      where: { id: stored.userId, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
    await tx.refreshToken.deleteMany({ where: { userId: stored.userId } });
  });
}

export async function getProfile(id: number) {
  const user = await prisma.user.findUnique({ where: { id } });

  if (!user) {
    // token is valid but the account no longer exists
    throw unauthorized();
  }

  return publicUser(user);
}
