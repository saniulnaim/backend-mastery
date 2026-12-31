import bcrypt from 'bcryptjs';
import type { User } from '../generated/prisma/client.js';
import prisma from './prisma.js';

/**
 * Creates the first admin (only admins may create products in products-service).
 * Safe to run again: an existing admin is left as it is. Fails if the email
 * belongs to a user who isn't an admin. It doesn't promote them: whoever
 * registered that email knows its password.
 */
export async function seedAdmin(): Promise<User> {
  const email = (process.env.ADMIN_EMAIL ?? 'admin@example.com').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? '';

  // No default password: a fallback would quietly create an admin whose
  // password is in the repo. Same length rule as /auth/register.
  if (password.length < 8 || password.length > 72) {
    throw new Error('Set ADMIN_PASSWORD in .env (8 to 72 characters) before seeding the admin.');
  }

  const admin = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, name: 'Admin', role: 'ADMIN', passwordHash: await bcrypt.hash(password, 10) },
  });

  if (admin.role !== 'ADMIN') {
    throw new Error(`${email} is already registered and is not an admin. Set another ADMIN_EMAIL in .env.`);
  }

  return admin;
}
