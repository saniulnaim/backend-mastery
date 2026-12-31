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
});

afterAll(async () => {
  await app.close();
  await auth.close();
});

const create = (name: string, token = adminToken) =>
  request(app.getHttpServer())
    .post('/categories')
    .set('Authorization', `Bearer ${token}`)
    .send({ name });

describe('reading categories', () => {
  it('lists them by name, without a token', async () => {
    await create('Mugs');
    await create('Books');

    const res = await request(app.getHttpServer()).get('/categories');

    expect(res.status).toBe(200);
    expect(res.body.map((c: { name: string }) => c.name)).toEqual([
      'Books',
      'Mugs',
    ]);
  });

  it('gets one by id, 404 if missing, 400 if the id is not a number', async () => {
    const { body } = await create('Mugs');

    expect(
      (await request(app.getHttpServer()).get(`/categories/${body.id}`)).body,
    ).toMatchObject({ name: 'Mugs', slug: 'mugs' });
    expect(
      (await request(app.getHttpServer()).get('/categories/999999')).status,
    ).toBe(404);
    expect(
      (await request(app.getHttpServer()).get('/categories/abc')).status,
    ).toBe(400);
  });
});

describe('changing categories (admin only)', () => {
  it('creates one with a slug', async () => {
    const res = await create('Home & Garden');

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Home & Garden',
      slug: 'home-garden',
    });
  });

  it('needs an admin token: 401 without one, 403 for a customer', async () => {
    expect(
      (
        await request(app.getHttpServer())
          .post('/categories')
          .send({ name: 'Mugs' })
      ).status,
    ).toBe(401);
    expect((await create('Mugs', customerToken)).status).toBe(403);
  });

  it('refuses a name that is taken with 409', async () => {
    await create('Home & Garden');
    await create('বই');

    expect((await create('Home & Garden')).status).toBe(409);
    expect((await create('বই')).status).toBe(409);
  });

  it('gives a different name with the same slug the next free slug', async () => {
    await create('Home & Garden');
    expect((await create('Home Garden')).body.slug).toBe('home-garden-2');

    // No Latin letters, so both slugs start as "item".
    expect((await create('বই')).body).toMatchObject({
      name: 'বই',
      slug: 'item',
    });
    const toys = await create('খেলনা');
    expect(toys.status).toBe(201);
    expect(toys.body.slug).toBe('item-2');
  });

  it('renames to a taken slug with the next free one, to a taken name with 409, and keeps its own slug', async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    await create('বই');
    const { body } = await create('Toys');
    const rename = (name: string) =>
      request(app.getHttpServer())
        .patch(`/categories/${body.id}`)
        .set(auth)
        .send({ name });

    expect((await rename('খেলনা')).body.slug).toBe('item-2');
    expect((await rename('খেলনা')).body.slug).toBe('item-2');
    expect((await rename('বই')).status).toBe(409);
  });

  it('validates the body', async () => {
    const res = await create('');

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation failed');
  });

  it('refuses a NUL character in the name with 400, not 500', async () => {
    expect((await create('a\0b')).status).toBe(400);
  });

  it('renames one, and 404s for a missing one', async () => {
    const { body } = await create('Mugs');
    const auth = { Authorization: `Bearer ${adminToken}` };

    const res = await request(app.getHttpServer())
      .patch(`/categories/${body.id}`)
      .set(auth)
      .send({ name: 'Cups' });
    expect(res.body).toMatchObject({ name: 'Cups', slug: 'cups' });

    expect(
      (
        await request(app.getHttpServer())
          .patch('/categories/999999')
          .set(auth)
          .send({ name: 'X' })
      ).status,
    ).toBe(404);
  });

  it('deletes an empty one, but not one with products (409)', async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    const empty = (await create('Empty')).body;
    const used = (await create('Used')).body;
    await products.save({
      name: 'Mug',
      slug: 'mug',
      priceCents: 100,
      stock: 1,
      categoryId: used.id,
    });

    expect(
      (
        await request(app.getHttpServer())
          .delete(`/categories/${empty.id}`)
          .set(auth)
      ).status,
    ).toBe(204);
    expect(
      (
        await request(app.getHttpServer())
          .delete(`/categories/${used.id}`)
          .set(auth)
      ).status,
    ).toBe(409);
    expect(
      (
        await request(app.getHttpServer())
          .delete(`/categories/${empty.id}`)
          .set(auth)
      ).status,
    ).toBe(404);
  });
});
