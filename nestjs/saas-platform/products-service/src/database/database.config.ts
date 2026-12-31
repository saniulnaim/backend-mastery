import type { PostgresDataSourceOptions } from 'typeorm/driver/postgres/PostgresDataSourceOptions.js';
import { Category } from '../categories/category.entity.js';
import { Product } from '../products/product.entity.js';
import { CreateCategoriesAndProducts1798714536039 } from './migrations/1798714536039-CreateCategoriesAndProducts.js';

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
    entities: [Category, Product],
    migrations: [CreateCategoriesAndProducts1798714536039],
    synchronize: false,
  };
}
