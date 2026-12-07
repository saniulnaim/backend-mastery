import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import prisma from '../lib/prisma';

const api = () => request(app);
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function resetDatabase() {
  await prisma.review.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.cartItem.deleteMany();
  await prisma.cart.deleteMany();
  await prisma.product.deleteMany();
  await prisma.category.deleteMany();
  await prisma.user.deleteMany();
}

async function registerCustomer(email = 'jane@example.com') {
  const res = await api()
    .post('/auth/register')
    .send({ email, password: 'password123', name: 'Jane' });
  return res.body.token as string;
}

async function createProduct() {
  const category = await prisma.category.create({
    data: { name: 'Gadgets', slug: 'gadgets' },
  });
  return prisma.product.create({
    data: {
      name: 'Mouse',
      slug: 'mouse',
      priceCents: 1999,
      stock: 10,
      categoryId: category.id,
    },
  });
}

beforeEach(resetDatabase);
afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe('POST /products/:id/reviews', () => {
  it('creates a review for the logged-in user', async () => {
    const token = await registerCustomer();
    const product = await createProduct();

    const res = await api()
      .post(`/products/${product.id}/reviews`)
      .set(bearer(token))
      .send({ rating: 5, comment: '  Great  ' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      productId: product.id,
      rating: 5,
      comment: 'Great',
    });
  });

  it('defaults the comment to an empty string', async () => {
    const token = await registerCustomer();
    const product = await createProduct();

    const res = await api()
      .post(`/products/${product.id}/reviews`)
      .set(bearer(token))
      .send({ rating: 3 });

    expect(res.status).toBe(201);
    expect(res.body.comment).toBe('');
  });

  it('requires a token', async () => {
    const product = await createProduct();
    const res = await api()
      .post(`/products/${product.id}/reviews`)
      .send({ rating: 5 });
    expect(res.status).toBe(401);
  });

  it('rejects ratings outside 1-5 and unknown fields', async () => {
    const token = await registerCustomer();
    const product = await createProduct();

    for (const body of [{ rating: 0 }, { rating: 6 }, { rating: 2.5 }, { rating: 4, extra: 1 }]) {
      const res = await api()
        .post(`/products/${product.id}/reviews`)
        .set(bearer(token))
        .send(body);
      expect(res.status).toBe(400);
    }
  });

  it('returns 404 for an unknown product', async () => {
    const token = await registerCustomer();
    const res = await api()
      .post('/products/9999/reviews')
      .set(bearer(token))
      .send({ rating: 4 });
    expect(res.status).toBe(404);
  });

  it('returns 409 when the same user reviews a product twice', async () => {
    const token = await registerCustomer();
    const product = await createProduct();
    const send = () =>
      api()
        .post(`/products/${product.id}/reviews`)
        .set(bearer(token))
        .send({ rating: 4 });

    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(409);
  });
});

describe('GET /products/:id/reviews', () => {
  async function addReviews(productId: number, count: number) {
    for (let i = 1; i <= count; i++) {
      const user = await prisma.user.create({
        data: { email: `u${i}@example.com`, name: `User ${i}`, passwordHash: 'x' },
      });
      await prisma.review.create({
        data: { userId: user.id, productId, rating: ((i - 1) % 5) + 1, comment: `c${i}` },
      });
    }
  }

  it('is public and lists newest first with the reviewer name only', async () => {
    const product = await createProduct();
    await addReviews(product.id, 3);

    const res = await api().get(`/products/${product.id}/reviews`);

    expect(res.status).toBe(200);
    expect(res.body.data.map((r: { comment: string }) => r.comment)).toEqual(['c3', 'c2', 'c1']);
    expect(res.body.data[0].user).toEqual({ name: 'User 3' });
    expect(JSON.stringify(res.body)).not.toContain('example.com');
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });
  });

  it('paginates', async () => {
    const product = await createProduct();
    await addReviews(product.id, 5);

    const res = await api().get(`/products/${product.id}/reviews?page=2&limit=2`);

    expect(res.body.data.map((r: { comment: string }) => r.comment)).toEqual(['c3', 'c2']);
    expect(res.body.meta).toEqual({ page: 2, limit: 2, total: 5, totalPages: 3 });
  });

  it('returns an empty page for a product without reviews', async () => {
    const product = await createProduct();
    const res = await api().get(`/products/${product.id}/reviews`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.total).toBe(0);
  });

  it('returns 404 for an unknown product and 400 for bad input', async () => {
    expect((await api().get('/products/9999/reviews')).status).toBe(404);
    expect((await api().get('/products/abc/reviews')).status).toBe(400);
    const product = await createProduct();
    expect((await api().get(`/products/${product.id}/reviews?limit=0`)).status).toBe(400);
  });
});

describe('GET /products/:id/rating-summary', () => {
  async function reviewWith(productId: number, ratings: number[]) {
    for (const [i, rating] of ratings.entries()) {
      const user = await prisma.user.create({
        data: { email: `r${i}@example.com`, name: `R${i}`, passwordHash: 'x' },
      });
      await prisma.review.create({ data: { userId: user.id, productId, rating } });
    }
  }

  it('returns count, average and the star histogram', async () => {
    const product = await createProduct();
    await reviewWith(product.id, [5, 5, 4, 2, 1, 5]);

    const res = await api().get(`/products/${product.id}/rating-summary`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      productId: product.id,
      count: 6,
      average: 3.67,
      distribution: { 1: 1, 2: 1, 3: 0, 4: 1, 5: 3 },
    });
  });

  it('only counts reviews of that product', async () => {
    const product = await createProduct();
    const other = await prisma.product.create({
      data: { name: 'Other', slug: 'other', priceCents: 1, stock: 1, categoryId: product.categoryId },
    });
    await reviewWith(product.id, [4]);

    const res = await api().get(`/products/${other.id}/rating-summary`);
    expect(res.body.count).toBe(0);
  });

  it('returns zeros and a null average when there are no reviews', async () => {
    const product = await createProduct();
    const res = await api().get(`/products/${product.id}/rating-summary`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      productId: product.id,
      count: 0,
      average: null,
      distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    });
  });

  it('returns 404 for an unknown product and 400 for a bad id', async () => {
    expect((await api().get('/products/9999/rating-summary')).status).toBe(404);
    expect((await api().get('/products/abc/rating-summary')).status).toBe(400);
  });
});
