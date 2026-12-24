import { defineConfig } from 'vitest/config';
import { TEST_DATABASE_URL } from './src/tests/test-database.js';

export default defineConfig({
  test: {
    env: { DATABASE_URL: TEST_DATABASE_URL },
    globalSetup: ['./src/tests/global-setup.ts'],
    setupFiles: ['./src/tests/setup-keys.ts'],
    // One shared test database: run files one at a time.
    fileParallelism: false,
  },
});
