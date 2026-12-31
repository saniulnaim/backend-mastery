import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DataSource, type Repository } from 'typeorm';
import { Category } from '../src/categories/category.entity.js';
import { Product } from '../src/products/product.entity.js';
import { createApp } from './create-app.js';
import { startFakeAuthService } from './fake-auth-service.js';

let auth: Awaited<ReturnType<typeof startFakeAuthService>>;
let app: NestExpressApplication;
let categories: Repository<Category>;
let products: Repository<Product>;
let adminToken: string;
let customerToken: string;
let mugs: { id: number };
let books: { id: number };

beforeAll(async () => {
  auth = await startFakeAuthService();
  process.env.AUTH_JWKS_URL = auth.jwksUrl;
  app = await createApp();
  categories = app.get(DataSource).getRepository(Category);
  products = app.get(DataSource).getRepository(Product);
  adminToken = await auth.sign({ sub: '1', role: 'ADMIN' });
  customerToken = await auth.sign({ sub: '2', role: 'CUSTOMER' });
});

beforeEach(async () => {
  await products.deleteAll();
  await categories.deleteAll();
  mugs = await categories.save({ name: 'Mugs', slug: 'mugs' });
  books = await categories.save({ name: 'Books', slug: 'books' });
});

afterAll(async () => {
  await app.close();
  await auth.close();
});

const asAdmin = () => ({ Authorization: `Bearer ${adminToken}` });
const create = (body: object, token = adminToken) =>
  request(app.getHttpServer())
    .post('/products')
    .set('Authorization', `Bearer ${token}`)
    .send(body);
const mug = () => ({
  name: 'Red Mug',
  description: 'A red mug',
  priceCents: 1200,
  stock: 5,
  categoryId: mugs.id,
});
const list = (query = '') =>
  request(app.getHttpServer()).get(`/products${query}`);

describe('creating products (admin only)', () => {
  it('creates one with a slug and its category', async () => {
    const res = await create(mug());

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Red Mug',
      slug: 'red-mug',
      priceCents: 1200,
      stock: 5,
      category: { id: mugs.id, name: 'Mugs', slug: 'mugs' },
    });
  });

  it('needs an admin token: 401 without one, 403 for a customer', async () => {
    expect(
      (await request(app.getHttpServer()).post('/products').send(mug())).status,
    ).toBe(401);
    expect((await create(mug(), customerToken)).status).toBe(403);
  });

  it('gives a second product with the same name the next free slug', async () => {
    await create(mug());
    const res = await create(mug());

    expect(res.body.slug).toBe('red-mug-2');
  });

  it('gives products created at the same moment different slugs', async () => {
    const results = await Promise.all(
      Array.from({ length: 3 }, () => create(mug())),
    );

    expect(results.map((res) => res.status)).toEqual([201, 201, 201]);
    expect(new Set(results.map((res) => res.body.slug)).size).toBe(3);
  });

  it('404s for a category that does not exist', async () => {
    const res = await create({ ...mug(), categoryId: 999999 });

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Category not found');
  });

  it('validates the body', async () => {
    const res = await create({
      name: '',
      priceCents: -1,
      stock: 1.5,
      categoryId: mugs.id,
      extra: true,
    });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation failed');
  });
});

describe('reading products (no token needed)', () => {
  beforeEach(async () => {
    await create({ ...mug(), name: 'Red Mug', priceCents: 1200 });
    await create({ ...mug(), name: 'Blue Mug', priceCents: 900, stock: 0 });
    await create({
      name: 'Backend Book',
      description: 'Learn Express',
      priceCents: 3000,
      stock: 2,
      categoryId: books.id,
    });
  });

  it('lists them newest first, with page info', async () => {
    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body.data.map((p: { name: string }) => p.name)).toEqual([
      'Backend Book',
      'Blue Mug',
      'Red Mug',
    ]);
    expect(res.body.meta).toEqual({
      page: 1,
      limit: 20,
      total: 3,
      totalPages: 1,
    });
  });

  it('pages', async () => {
    const res = await list('?limit=2&page=2');

    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta).toEqual({
      page: 2,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
  });

  it('searches name and description, ignoring case', async () => {
    expect((await list('?q=MUG')).body.meta.total).toBe(2);
    expect((await list('?q=express')).body.data[0].name).toBe('Backend Book');
  });

  it('searches for % and _ as they are, not as wildcards', async () => {
    await create({ ...mug(), name: '50% off_mug' });

    for (const q of ['50%25', '%25', '_']) {
      expect((await list(`?q=${q}`)).body.meta.total, q).toBe(1);
    }
    expect((await list('?q=%5C')).body.meta.total).toBe(0);
  });

  it('filters by category, price and stock', async () => {
    expect((await list(`?categoryId=${books.id}`)).body.meta.total).toBe(1);
    expect(
      (await list('?minPrice=1000&maxPrice=2000')).body.data.map(
        (p: { name: string }) => p.name,
      ),
    ).toEqual(['Red Mug']);
    expect((await list('?inStock=true')).body.meta.total).toBe(2);
    expect((await list('?q=mug&inStock=true')).body.meta.total).toBe(1);
  });

  it('sorts', async () => {
    const names = async (sort: string) =>
      (await list(`?sort=${sort}`)).body.data.map(
        (p: { name: string }) => p.name,
      );

    expect(await names('price_asc')).toEqual([
      'Blue Mug',
      'Red Mug',
      'Backend Book',
    ]);
    expect(await names('price_desc')).toEqual([
      'Backend Book',
      'Red Mug',
      'Blue Mug',
    ]);
    expect(await names('name')).toEqual([
      'Backend Book',
      'Blue Mug',
      'Red Mug',
    ]);
  });

  it('refuses a bad query', async () => {
    expect((await list('?minPrice=500&maxPrice=100')).status).toBe(400);
    expect((await list('?sort=random')).status).toBe(400);
    expect((await list('?limit=1000')).status).toBe(400);
  });

  it('refuses numbers too large for the database with 400, not 500', async () => {
    for (const field of ['page', 'minPrice', 'maxPrice', 'categoryId']) {
      expect((await list(`?${field}=2147483648`)).status, field).toBe(400);
      expect((await list(`?${field}=2147483647`)).status, field).toBe(200);
    }
    expect((await list('?page=2147483647&limit=100')).status).toBe(200);
  });

  it('refuses a NUL character in text with 400, not 500', async () => {
    expect((await list('?q=a%00b')).status).toBe(400);
    expect((await create({ ...mug(), name: 'a\0b' })).status).toBe(400);
    expect((await create({ ...mug(), description: 'a\0b' })).status).toBe(400);
  });

  it('gets one by id with its category, 404 if missing, 400 if the id is not a number', async () => {
    const [first] = (await list('?sort=name')).body.data;

    expect(
      (await request(app.getHttpServer()).get(`/products/${first.id}`)).body,
    ).toMatchObject({ name: 'Backend Book', category: { name: 'Books' } });
    expect(
      (await request(app.getHttpServer()).get('/products/999999')).status,
    ).toBe(404);
    expect(
      (await request(app.getHttpServer()).get('/products/abc')).status,
    ).toBe(400);
  });
});

describe('changing and deleting products (admin only)', () => {
  it('updates only the fields sent, and a new name gets a new slug', async () => {
    const { body } = await create(mug());

    const price = await request(app.getHttpServer())
      .patch(`/products/${body.id}`)
      .set(asAdmin())
      .send({ priceCents: 1500 });
    expect(price.body).toMatchObject({
      name: 'Red Mug',
      slug: 'red-mug',
      priceCents: 1500,
      description: 'A red mug',
    });

    const renamed = await request(app.getHttpServer())
      .patch(`/products/${body.id}`)
      .set(asAdmin())
      .send({ name: 'Green Mug' });
    expect(renamed.body).toMatchObject({
      name: 'Green Mug',
      slug: 'green-mug',
    });
  });

  it('keeps its own slug when renamed to the same name', async () => {
    const { body } = await create(mug());

    const res = await request(app.getHttpServer())
      .patch(`/products/${body.id}`)
      .set(asAdmin())
      .send({ name: 'Red Mug' });
    expect(res.body.slug).toBe('red-mug');
  });

  it('refuses an empty update, a missing product and a missing category', async () => {
    const { body } = await create(mug());

    expect(
      (
        await request(app.getHttpServer())
          .patch(`/products/${body.id}`)
          .set(asAdmin())
          .send({})
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app.getHttpServer())
          .patch('/products/999999')
          .set(asAdmin())
          .send({ stock: 1 })
      ).status,
    ).toBe(404);
    const noCategory = await request(app.getHttpServer())
      .patch(`/products/${body.id}`)
      .set(asAdmin())
      .send({ categoryId: 999999 });
    expect(noCategory.status).toBe(404);
    expect(noCategory.body.message).toBe('Category not found');
  });

  it('a customer can neither change nor delete', async () => {
    const { body } = await create(mug());
    const asCustomer = { Authorization: `Bearer ${customerToken}` };

    expect(
      (
        await request(app.getHttpServer())
          .patch(`/products/${body.id}`)
          .set(asCustomer)
          .send({ stock: 0 })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .delete(`/products/${body.id}`)
          .set(asCustomer)
      ).status,
    ).toBe(403);
  });

  it('deletes, then 404s', async () => {
    const { body } = await create(mug());

    expect(
      (
        await request(app.getHttpServer())
          .delete(`/products/${body.id}`)
          .set(asAdmin())
      ).status,
    ).toBe(204);
    expect(
      (
        await request(app.getHttpServer())
          .delete(`/products/${body.id}`)
          .set(asAdmin())
      ).status,
    ).toBe(404);
  });
});
