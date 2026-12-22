import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { RefreshToken } from '../auth/entities/refresh-token.entity.js';
import { VerificationToken } from '../auth/entities/verification-token.entity.js';
import { Cart } from '../cart/entities/cart.entity.js';
import { CartItem } from '../cart/entities/cart-item.entity.js';
import { Category } from '../categories/entities/category.entity.js';
import { OrderItem } from '../orders/entities/order-item.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { Product } from '../products/entities/product.entity.js';
import { Review } from '../reviews/entities/review.entity.js';
import { User } from '../users/entities/user.entity.js';

export const entities = [
  User,
  Category,
  Product,
  Cart,
  CartItem,
  Order,
  OrderItem,
  Review,
  RefreshToken,
  VerificationToken,
];

/**
 * Compiled migrations sit next to this file (dist/database/migrations/*.js).
 * Forward slashes, because the glob library treats backslashes as escapes.
 */
export const migrationsGlob = `${import.meta.dirname.replaceAll('\\', '/')}/migrations/*.js`;

/**
 * SQLite file taken from DATABASE_URL ("file:./dev.db", same format as the
 * Express project).
 *
 * - ":memory:" (the e2e tests): tables are built straight from the entities, which
 *   is fast. test/migrations.e2e-spec.ts checks that the migrations produce the same
 *   schema, so this shortcut cannot hide a missing migration.
 * - any file: the schema comes only from migrations, which run on startup. After
 *   changing an entity, run `npm run migration:generate`.
 */
export function databaseConfig(): TypeOrmModuleOptions {
  const url = process.env.DATABASE_URL ?? 'file:./dev.db';
  const database = url.replace(/^file:/, '');

  if (database === ':memory:') {
    return { type: 'better-sqlite3', database, entities, synchronize: true };
  }

  return {
    type: 'better-sqlite3',
    database,
    entities,
    migrations: [migrationsGlob],
    migrationsRun: true,
    synchronize: false,
  };
}
