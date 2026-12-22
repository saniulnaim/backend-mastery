import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestApp } from './helpers.js';

describe('Database indexes', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeEach(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
  });

  afterEach(async () => {
    await app.close();
  });

  /** Column lists of every index on a table, e.g. [["status","createdAt"]]. */
  async function indexColumns(table: string): Promise<string[][]> {
    const indexes: { name: string }[] = await dataSource.query(
      `PRAGMA index_list("${table}")`,
    );
    const result: string[][] = [];

    for (const { name } of indexes) {
      const cols: { name: string }[] = await dataSource.query(
        `PRAGMA index_info("${name}")`,
      );
      result.push(cols.map((c) => c.name));
    }

    return result;
  }

  it('indexes orders by (status, createdAt) and by userId', async () => {
    const indexes = await indexColumns('orders');
    expect(indexes).toContainEqual(['status', 'createdAt']);
    expect(indexes).toContainEqual(['userId']);
  });

  it('indexes order_items by orderId and by productId', async () => {
    const indexes = await indexColumns('order_items');
    expect(indexes).toContainEqual(['orderId']);
    expect(indexes).toContainEqual(['productId']);
  });

  it('indexes reviews by productId and keeps the unique (userId, productId)', async () => {
    const indexes = await indexColumns('reviews');
    expect(indexes).toContainEqual(['productId']);
    expect(indexes).toContainEqual(['userId', 'productId']);
  });
});
