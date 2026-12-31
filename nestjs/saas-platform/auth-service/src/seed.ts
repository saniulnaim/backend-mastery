import dataSource from './database/data-source.js';
import { seedAdmin } from './database/seed-admin.js';

// `npm run db:seed`
await dataSource.initialize();
try {
  const admin = await seedAdmin(dataSource);
  console.log(`Admin ready: ${admin.email} (id ${admin.id})`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await dataSource.destroy();
}
