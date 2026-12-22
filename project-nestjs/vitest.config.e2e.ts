import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    // Tests never touch dev.db: every run gets a throwaway in-memory database.
    env: {
      DATABASE_URL: ':memory:',
      JWT_SECRET: 'test-secret',
      // high, so ordinary tests never hit the login limit; auth-limits tests lower it
      AUTH_RATE_LIMIT_MAX: '10000',
    },
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
  },
});
