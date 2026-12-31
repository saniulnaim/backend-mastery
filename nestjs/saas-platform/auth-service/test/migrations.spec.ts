import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseConfig } from '../src/database/database.config.js';

let dataSource: DataSource;

beforeAll(async () => {
  dataSource = await new DataSource(databaseConfig()).initialize();
});

afterAll(async () => {
  await dataSource.destroy();
});

const usersTableExists = async () => {
  const [row] = await dataSource.query(
    `SELECT to_regclass('public.users') IS NOT NULL AS found`,
  );
  return row.found as boolean;
};

// global-setup.ts has already run the migrations.
describe('migrations', () => {
  it('build the same schema as the entities (no migration is missing)', async () => {
    const pending = await dataSource.driver.createSchemaBuilder().log();

    expect(pending.upQueries.map((q) => q.query)).toEqual([]);
  });

  it('can be reverted and run again', async () => {
    try {
      for (const _ of dataSource.migrations)
        await dataSource.undoLastMigration();
      expect(await usersTableExists()).toBe(false);
    } finally {
      await dataSource.runMigrations();
    }
    expect(await usersTableExists()).toBe(true);
  });
});
