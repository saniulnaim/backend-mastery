import { defineConfig } from 'vitest/config';
import { TEST_DATABASE_URL } from './test/test-database.js';

export default defineConfig({
  test: {
    env: { DATABASE_URL: TEST_DATABASE_URL },
    globalSetup: ['./test/global-setup.ts'],
    include: ['test/**/*.spec.ts'],
    // One shared test database: run files one at a time.
    fileParallelism: false,
  },
});
