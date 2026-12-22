import type { INestApplication } from '@nestjs/common';
import { DataSource, type Repository } from 'typeorm';
import { Category } from '../src/categories/entities/category.entity.js';
import { Product } from '../src/products/entities/product.entity.js';
import { Review } from '../src/reviews/entities/review.entity.js';
import { User } from '../src/users/entities/user.entity.js';
import { createTestApp } from './helpers.js';

describe('Review entity (database constraints)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let reviews: Repository<Review>;
  let users: Repository<User>;
  let products: Repository<Product>;
  let userId: number;
  let productId: number;

  beforeEach(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    reviews = dataSource.getRepository(Review);
    users = dataSource.getRepository(User);
    products = dataSource.getRepository(Product);

    const category = await dataSource.getRepository(Category).save({ name: 'Gadgets', slug: 'gadgets' });
    productId = (
      await products.save({
        name: 'Mouse',
        slug: 'mouse',
        priceCents: 1999,
        stock: 5,
        categoryId: category.id,
      })
    ).id;
    userId = (
      await users.save({ email: 'a@example.com', name: 'A', passwordHash: 'x' })
    ).id;
  });

  afterEach(async () => {
    await app.close();
  });

  it('saves a review and defaults the comment to an empty string', async () => {
    const saved = await reviews.save({ userId, productId, rating: 4 });
    expect(saved.comment).toBe('');
    expect(saved.createdAt).toBeInstanceOf(Date);
  });

  it('rejects ratings outside 1-5 (CHECK constraint)', async () => {
    for (const rating of [0, 6]) {
      await expect(reviews.save({ userId, productId, rating })).rejects.toThrow();
    }
  });

  it('allows only one review per user and product (UNIQUE)', async () => {
    await reviews.save({ userId, productId, rating: 5 });
    await expect(reviews.save({ userId, productId, rating: 1 })).rejects.toThrow();
  });

  it('deletes reviews with their product or user (ON DELETE CASCADE)', async () => {
    await reviews.save({ userId, productId, rating: 5 });
    await products.delete(productId);
    expect(await reviews.count()).toBe(0);

    const other = await products.save({
      name: 'Pad',
      slug: 'pad',
      priceCents: 1,
      stock: 1,
      categoryId: (await dataSource.getRepository(Category).findOneByOrFail({ slug: 'gadgets' })).id,
    });
    await reviews.save({ userId, productId: other.id, rating: 3 });
    await users.delete(userId);
    expect(await reviews.count()).toBe(0);
  });
});
