import type { PostgresDataSourceOptions } from 'typeorm/driver/postgres/PostgresDataSourceOptions.js';
import { User } from '../users/user.entity.js';
import { CreateUsers1798701478659 } from './migrations/1798701478659-CreateUsers.js';

/**
 * The schema comes only from migrations (`npm run db:migrate`), never from
 * `synchronize`. After changing an entity, run `npm run db:generate` and add
 * the new class to `migrations` below; test/migrations.spec.ts fails otherwise.
 */
export function databaseConfig(): PostgresDataSourceOptions {
  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error('DATABASE_URL is not configured');
  }

  return {
    type: 'postgres',
    url,
    entities: [User],
    migrations: [CreateUsers1798701478659],
    synchronize: false,
  };
}
