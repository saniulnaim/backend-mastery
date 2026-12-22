import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  bearer,
  createProduct,
  createTestApp,
  loginAdmin,
  registerCustomer,
} from './helpers.js';

describe('Reviews (e2e)', () => {
  let app: INestApplication;
  let admin: string;
  let jane: string;
  let productId: number;

  beforeEach(async () => {
    app = await createTestApp();
    admin = await loginAdmin(app);
    jane = await registerCustomer(app);
    productId = (await createProduct(app, admin)).id;
  });

  afterEach(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const review = (token: string, body: unknown, id: number | string = productId) =>
    http().post(`/products/${id}/reviews`).set(bearer(token)).send(body as object);

  describe('POST /products/:id/reviews', () => {
    it('requires a token', async () => {
      await http().post(`/products/${productId}/reviews`).send({ rating: 5 }).expect(401);
    });

    it('creates a review and trims the comment', async () => {
      const res = await review(jane, { rating: 5, comment: '  Great  ' }).expect(201);

      expect(res.body).toMatchObject({ productId, rating: 5, comment: 'Great' });
      expect(res.body.id).toEqual(expect.any(Number));
      expect(res.body.createdAt).toEqual(expect.any(String));
      // only the review itself comes back, never the user
      expect(Object.keys(res.body).sort()).toEqual(
        ['comment', 'createdAt', 'id', 'productId', 'rating'],
      );
    });

    it('defaults the comment to an empty string', async () => {
      const res = await review(jane, { rating: 3 }).expect(201);
      expect(res.body.comment).toBe('');
    });

    it('rejects ratings outside 1-5, non-integers, and unknown fields', async () => {
      for (const body of [
        { rating: 0 },
        { rating: 6 },
        { rating: 2.5 },
        { rating: '5' },
        {},
        { rating: 4, extra: 1 },
        { rating: 4, comment: 'x'.repeat(1001) },
      ]) {
        const res = await review(jane, body).expect(400);
        expect(res.body.message).toBe('Validation failed');
      }
    });

    it('returns 404 for an unknown product and 400 for a bad id', async () => {
      await review(jane, { rating: 4 }, 9999).expect(404);
      const res = await review(jane, { rating: 4 }, 'abc').expect(400);
      expect(res.body.message).toBe('Invalid product ID');
    });

    it('returns 409 when the same user reviews a product twice', async () => {
      await review(jane, { rating: 4 }).expect(201);
      const res = await review(jane, { rating: 1 }).expect(409);
      expect(res.body.message).toBe('You have already reviewed this product');
    });

    it('lets different users review the same product, and one user review different products', async () => {
      const bob = await registerCustomer(app, 'bob@example.com');
      const other = (await createProduct(app, admin, { name: 'Keyboard' })).id;

      await review(jane, { rating: 5 }).expect(201);
      await review(bob, { rating: 2 }).expect(201);
      await review(jane, { rating: 4 }, other).expect(201);
    });
  });

  describe('GET /products/:id/rating-summary', () => {
    const summary = (id: number | string = productId) =>
      http().get(`/products/${id}/rating-summary`);

    it('returns zeros and a null average when there are no reviews', async () => {
      const res = await summary().expect(200);
      expect(res.body).toEqual({
        productId,
        count: 0,
        average: null,
        distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      });
    });

    it('returns the count, rounded average and star histogram', async () => {
      const bob = await registerCustomer(app, 'bob@example.com');
      const carol = await registerCustomer(app, 'carol@example.com');
      await review(jane, { rating: 5 }).expect(201);
      await review(bob, { rating: 4 }).expect(201);
      await review(carol, { rating: 4 }).expect(201);

      const res = await summary().expect(200);
      expect(res.body).toEqual({
        productId,
        count: 3,
        average: 4.33,
        distribution: { 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 },
      });
    });

    it('ignores reviews of other products', async () => {
      const other = (await createProduct(app, admin, { name: 'Keyboard' })).id;
      await review(jane, { rating: 1 }, other).expect(201);

      const res = await summary().expect(200);
      expect(res.body.count).toBe(0);
    });

    it('returns 404 for an unknown product and 400 for a bad id', async () => {
      await summary(9999).expect(404);
      await summary('abc').expect(400);
    });
  });

  describe('GET /products/:id/reviews', () => {
    const list = (query = '', id: number | string = productId) =>
      http().get(`/products/${id}/reviews${query}`);

    it('is public and returns an empty page when there are no reviews', async () => {
      const res = await list().expect(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 });
    });

    it('shows the reviewer name only, never email or password', async () => {
      await review(jane, { rating: 5, comment: 'Great' }).expect(201);

      const res = await list().expect(200);
      expect(res.body.data).toHaveLength(1);
      const item = res.body.data[0];
      expect(item).toMatchObject({ rating: 5, comment: 'Great' });
      expect(typeof item.reviewer).toBe('string');
      expect(Object.keys(item).sort()).toEqual(
        ['comment', 'createdAt', 'id', 'rating', 'reviewer'],
      );
      expect(JSON.stringify(res.body)).not.toMatch(/email|password|@/i);
    });

    it('lists newest first and paginates', async () => {
      const bob = await registerCustomer(app, 'bob@example.com');
      const carol = await registerCustomer(app, 'carol@example.com');
      await review(jane, { rating: 1 }).expect(201);
      await review(bob, { rating: 2 }).expect(201);
      await review(carol, { rating: 3 }).expect(201);

      const first = await list('?limit=2').expect(200);
      expect(first.body.data.map((r: { rating: number }) => r.rating)).toEqual([3, 2]);
      expect(first.body.meta).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });

      const second = await list('?limit=2&page=2').expect(200);
      expect(second.body.data.map((r: { rating: number }) => r.rating)).toEqual([1]);
    });

    it('only returns reviews of that product', async () => {
      const other = (await createProduct(app, admin, { name: 'Keyboard' })).id;
      await review(jane, { rating: 4 }).expect(201);
      await review(jane, { rating: 2 }, other).expect(201);

      const res = await list().expect(200);
      expect(res.body.meta.total).toBe(1);
      expect(res.body.data[0].rating).toBe(4);
    });

    it('rejects a bad page or limit, an unknown product and a bad id', async () => {
      await list('?page=0').expect(400);
      await list('?limit=101').expect(400);
      await list('', 9999).expect(404);
      await list('', 'abc').expect(400);
    });
  });
});
