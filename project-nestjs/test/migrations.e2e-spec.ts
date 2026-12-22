import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DataSource, type MigrationInterface } from 'typeorm';
import { entities } from '../src/database/database.config.js';

const migrationsDir = join(import.meta.dirname, '../src/database/migrations');

/** Every migration class exported from src/database/migrations/*.ts. */
async function loadMigrations() {
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.ts'));
  const modules = await Promise.all(
    files.map((f) => import(pathToFileURL(join(migrationsDir, f)).href)),
  );
  return modules.flatMap(
    (m) => Object.values(m) as (new () => MigrationInterface)[],
  );
}

describe('Migrations', () => {
  let dataSource: DataSource;

  beforeEach(async () => {
    dataSource = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities,
      migrations: await loadMigrations(),
      synchronize: false,
    });
    await dataSource.initialize();
  });

  afterEach(async () => {
    await dataSource.destroy();
  });

  const tables = async (): Promise<string[]> =>
    (
      await dataSource.query(
        `SELECT name FROM sqlite_master WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%' AND name != 'migrations' ORDER BY name`,
      )
    ).map((r: { name: string }) => r.name);

  it('build the same schema as the entities (no migration is missing)', async () => {
    await dataSource.runMigrations();

    const pending = await dataSource.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map((q) => q.query)).toEqual([]);
  });

  it('create every table', async () => {
    await dataSource.runMigrations();
    expect(await tables()).toEqual([
      'cart_items',
      'carts',
      'categories',
      'order_items',
      'orders',
      'products',
      'refresh_tokens',
      'reviews',
      'users',
      'verification_tokens',
    ]);
  });

  it('can be reverted and run again', async () => {
    await dataSource.runMigrations();

    // undo them all, newest first
    for (const _ of await loadMigrations()) {
      await dataSource.undoLastMigration();
    }
    expect(await dataSource.showMigrations()).toBe(true); // all pending again
    expect(await tables()).toEqual([]);

    await dataSource.runMigrations();
    expect(await tables()).toHaveLength(10);
  });

  describe('AuthTokens (users rebuilt, other tables keep their data)', () => {
    const count = async (table: string): Promise<number> =>
      (await dataSource.query(`SELECT COUNT(*) AS n FROM "${table}"`))[0].n;

    /** One row in every table that points at users. */
    async function seed() {
      const q = (sql: string, params: unknown[] = []) => dataSource.query(sql, params);

      await q(`INSERT INTO users (email, passwordHash, name) VALUES ('a@example.com', 'hash', 'A')`);
      await q(`INSERT INTO categories (name, slug) VALUES ('Gadgets', 'gadgets')`);
      await q(
        `INSERT INTO products (name, slug, description, priceCents, stock, categoryId)
         VALUES ('Mouse', 'mouse', 'd', 1000, 5, 1)`,
      );
      await q(`INSERT INTO reviews (userId, productId, rating, comment) VALUES (1, 1, 5, 'ok')`);
      await q(`INSERT INTO carts (userId) VALUES (1)`);
      await q(`INSERT INTO orders (userId, status, totalCents) VALUES (1, 'PAID', 1000)`);
    }

    async function expectDataIntact() {
      expect(await dataSource.query(`PRAGMA foreign_key_check`)).toEqual([]);
      for (const table of ['users', 'reviews', 'carts', 'orders']) {
        expect(await count(table)).toBe(1);
      }

      // other tables must still reference "users", not a leftover temporary table
      const refs: { sql: string }[] = await dataSource.query(
        `SELECT sql FROM sqlite_master WHERE name IN ('reviews', 'carts', 'orders')`,
      );
      for (const { sql } of refs) {
        expect(sql).toContain('REFERENCES "users"');
        expect(sql).not.toContain('temporary_');
      }

      // reviews still delete with their user (orders deliberately do not)
      const fks: { table: string; on_delete: string }[] = await dataSource.query(
        `PRAGMA foreign_key_list(reviews)`,
      );
      expect(fks.find((fk) => fk.table === 'users')?.on_delete).toBe('CASCADE');
    }

    it('keeps existing rows and foreign keys when going down and up again', async () => {
      await dataSource.runMigrations();
      await seed();

      await dataSource.undoLastMigration(); // AuthTokens down
      expect(await tables()).not.toContain('refresh_tokens');
      expect(await count('users')).toBe(1);
      expect(await dataSource.query(`PRAGMA foreign_key_check`)).toEqual([]);

      await dataSource.runMigrations(); // AuthTokens up again
      expect(await tables()).toContain('refresh_tokens');
      await expectDataIntact();
    });

    it('lets a user without a password exist after the migration, and deletes tokens with the user', async () => {
      await dataSource.runMigrations();

      await dataSource.query(
        `INSERT INTO users (email, passwordHash, name, googleId) VALUES ('g@example.com', NULL, 'G', 'g-1')`,
      );
      await dataSource.query(
        `INSERT INTO refresh_tokens (userId, tokenHash, expiresAt) VALUES (1, 'h', datetime('now'))`,
      );
      await dataSource.query(
        `INSERT INTO verification_tokens (userId, type, tokenHash, expiresAt) VALUES (1, 'EMAIL_VERIFY', 'v', datetime('now'))`,
      );

      await dataSource.query(`DELETE FROM users`);
      expect(await count('refresh_tokens')).toBe(0);
      expect(await count('verification_tokens')).toBe(0);
    });

    it('turns a password-less user into an unusable hash when reverted', async () => {
      await dataSource.runMigrations();
      await dataSource.query(
        `INSERT INTO users (email, passwordHash, name, googleId) VALUES ('g@example.com', NULL, 'G', 'g-1')`,
      );

      await dataSource.undoLastMigration();

      const [row] = await dataSource.query(`SELECT passwordHash FROM users`);
      expect(row.passwordHash).toBe('');
    });
  });
});
