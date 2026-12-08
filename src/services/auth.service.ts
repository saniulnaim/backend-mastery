import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma.js';
import { signToken } from '../lib/auth.js';
import { badRequest, conflict, unauthorized } from '../lib/errors.js';
import {
  TOKEN_TTL,
  expiresAt,
  generateToken,
  hashToken,
  isExpired,
} from '../lib/tokens.js';
import type { User } from '../../generated/prisma/client';
import type {
  ChangePasswordInput,
  LoginInput,
  RefreshInput,
  RegisterInput,
} from '../validations/auth.validation.js';

const publicUser = (user: User) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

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

  return session(user);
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

export async function getProfile(id: number) {
  const user = await prisma.user.findUnique({ where: { id } });

  if (!user) {
    // token is valid but the account no longer exists
    throw unauthorized();
  }

  return publicUser(user);
}
