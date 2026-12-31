import pg from 'pg';
import { DataSource } from 'typeorm';
import { databaseConfig } from '../src/database/database.config.js';
import { TEST_DATABASE_URL } from './test-database.js';

// Creates the test database if it doesn't exist yet, then applies migrations.
export default async function setup(): Promise<void> {
  const url = new URL(TEST_DATABASE_URL);
  const database = url.pathname.slice(1);

  // CREATE DATABASE can't run inside the database being created, so connect
  // to the default "postgres" database for it.
  const admin = new pg.Client({
    connectionString: Object.assign(new URL(url), {
      pathname: '/postgres',
    }).toString(),
  });
  await admin.connect();
  const { rowCount } = await admin.query(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    [database],
  );
  if (rowCount === 0) await admin.query(`CREATE DATABASE "${database}"`);
  await admin.end();

  process.env.DATABASE_URL = TEST_DATABASE_URL;
  const dataSource = await new DataSource(databaseConfig()).initialize();
  await dataSource.runMigrations();
  await dataSource.destroy();
}
