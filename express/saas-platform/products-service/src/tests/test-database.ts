// The test database, never the dev one. Created if missing (see global-setup.ts).
// TEST_DATABASE_URL lets CI point at its own Postgres.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/express_saas_products_test';
