import 'dotenv/config';
import bcrypt from 'bcryptjs';
import prisma from '../src/lib/prisma.js';

// Creates the first admin (only admins may create products in products-service).
// Safe to run again: an existing admin is left as it is.
const email = (process.env.ADMIN_EMAIL ?? 'admin@example.com').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD ?? '';

// No default password: a fallback would quietly create an admin whose
// password is in the repo. Same length rule as /auth/register.
if (password.length < 8 || password.length > 72) {
  console.error('Set ADMIN_PASSWORD in .env (8 to 72 characters) before seeding the admin.');
  process.exit(1);
}

const admin = await prisma.user.upsert({
  where: { email },
  update: {},
  create: { email, name: 'Admin', role: 'ADMIN', passwordHash: await bcrypt.hash(password, 10) },
});

console.log(`Admin ready: ${admin.email} (id ${admin.id})`);
await prisma.$disconnect();
