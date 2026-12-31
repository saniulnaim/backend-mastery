import 'dotenv/config';
import prisma from '../src/lib/prisma.js';
import { seedAdmin } from '../src/lib/seed-admin.js';

// `npm run db:seed`
try {
  const admin = await seedAdmin();
  console.log(`Admin ready: ${admin.email} (id ${admin.id})`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
