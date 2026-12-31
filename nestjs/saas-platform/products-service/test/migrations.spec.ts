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

const tables = async () => {
  const rows: { name: string }[] = await dataSource.query(
    `SELECT tablename AS name FROM pg_tables
     WHERE schemaname = 'public' AND tablename <> 'migrations' ORDER BY 1`,
  );
  return rows.map((row) => row.name);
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
      expect(await tables()).toEqual([]);
    } finally {
      await dataSource.runMigrations();
    }
    expect(await tables()).toEqual(['categories', 'products']);
  });
});
