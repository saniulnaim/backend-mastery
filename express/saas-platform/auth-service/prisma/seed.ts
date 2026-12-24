import 'dotenv/config';
import bcrypt from 'bcryptjs';
import prisma from '../src/lib/prisma.js';

// Creates the first admin (only admins may create products in products-service).
// Safe to run again: an existing admin is left as it is.
const email = (process.env.ADMIN_EMAIL ?? 'admin@example.com').toLowerCase();
const password = process.env.ADMIN_PASSWORD ?? 'change-me-please';

const admin = await prisma.user.upsert({
  where: { email },
  update: {},
  create: { email, name: 'Admin', role: 'ADMIN', passwordHash: await bcrypt.hash(password, 10) },
});

console.log(`Admin ready: ${admin.email} (id ${admin.id})`);
await prisma.$disconnect();
