import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  bearer,
  createProduct,
  createTestApp,
  loginAdmin,
  registerCustomer,
} from './helpers.js';

describe('Admin stats (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let admin: string;
  let customer: string;
  let mouse: { id: number };
  let keyboard: { id: number };

  const http = () => request(app.getHttpServer());

  /** Inserts an order straight into the DB so the date and status are exact. */
  async function addOrder(
    createdAt: string,
    status: string,
    items: { productId: number; quantity: number; unitPriceCents: number; name: string }[],
  ) {
    const totalCents = items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0);
    const [{ id: userId }] = await db.query(`SELECT id FROM users WHERE role = 'CUSTOMER' LIMIT 1`);
    await db.query(
      `INSERT INTO orders (userId, status, totalCents, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)`,
      [userId, status, totalCents, createdAt, createdAt],
    );
    const [{ id: orderId }] = await db.query(`SELECT last_insert_rowid() AS id`);
    for (const i of items) {
      await db.query(
        `INSERT INTO order_items (orderId, productId, name, unitPriceCents, quantity) VALUES (?, ?, ?, ?, ?)`,
        [orderId, i.productId, i.name, i.unitPriceCents, i.quantity],
      );
    }
  }

  beforeEach(async () => {
    app = await createTestApp();
    db = app.get(DataSource);
    admin = await loginAdmin(app);
    customer = await registerCustomer(app);
    mouse = await createProduct(app, admin, { name: 'Mouse' });
    keyboard = await createProduct(app, admin, { name: 'Keyboard' });

    const m = { productId: mouse.id, name: 'Mouse', unitPriceCents: 1000 };
    const k = { productId: keyboard.id, name: 'Keyboard', unitPriceCents: 5000 };
    await addOrder('2026-03-01 10:00:00', 'PAID', [{ ...m, quantity: 2 }]);
    await addOrder('2026-03-01 18:30:00', 'PENDING', [{ ...m, quantity: 1 }, { ...k, quantity: 1 }]);
    await addOrder('2026-03-05 09:00:00', 'SHIPPED', [{ ...k, quantity: 3 }]);
    await addOrder('2026-03-05 12:00:00', 'CANCELLED', [{ ...m, quantity: 50 }]);
  });

  afterEach(async () => {
    await app.close();
  });

  describe('GET /admin/stats/sales-by-day', () => {
    it('groups orders by day and skips cancelled ones', async () => {
      const res = await http()
        .get('/admin/stats/sales-by-day?from=2026-03-01&to=2026-03-31')
        .set(bearer(admin))
        .expect(200);

      expect(res.body).toEqual({
        from: '2026-03-01',
        to: '2026-03-31',
        totalOrders: 3,
        totalRevenueCents: 2000 + 6000 + 15000,
        data: [
          { date: '2026-03-01', orders: 2, revenueCents: 8000 },
          { date: '2026-03-05', orders: 1, revenueCents: 15000 },
        ],
      });
    });

    it('returns an empty report for a range with no orders', async () => {
      const res = await http()
        .get('/admin/stats/sales-by-day?from=2020-01-01&to=2020-01-31')
        .set(bearer(admin))
        .expect(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.totalOrders).toBe(0);
    });

    it('defaults to the last 30 days', async () => {
      const res = await http().get('/admin/stats/sales-by-day').set(bearer(admin)).expect(200);
      const days = (Date.parse(res.body.to) - Date.parse(res.body.from)) / 86_400_000;
      expect(days).toBe(29);
    });

    it('rejects bad dates and from > to', async () => {
      for (const qs of ['from=nope', 'to=2026-13-40', 'from=2026-03-10&to=2026-03-01']) {
        await http().get(`/admin/stats/sales-by-day?${qs}`).set(bearer(admin)).expect(400);
      }
    });

    it('requires an admin', async () => {
      await http().get('/admin/stats/sales-by-day').expect(401);
      await http().get('/admin/stats/sales-by-day').set(bearer(customer)).expect(403);
    });
  });

  describe('GET /admin/stats/low-stock', () => {
    let books: { id: number };

    beforeEach(async () => {
      const cat = await http().post('/categories').set(bearer(admin)).send({ name: 'Books' });
      books = await createProduct(app, admin, {
        name: 'Novel',
        stock: 2,
        categoryId: cat.body.id,
      });
      await createProduct(app, admin, { name: 'Atlas', stock: 2, categoryId: cat.body.id });
      // explicit category: createProduct would otherwise reuse the first one listed
      const gadgets = (await http().get(`/products/${mouse.id}`)).body.category.id;
      await createProduct(app, admin, { name: 'Empty Box', stock: 0, categoryId: gadgets });
    });

    const lowStock = (qs = '') => http().get(`/admin/stats/low-stock${qs}`).set(bearer(admin));

    it('lists products at or below the threshold, lowest stock first', async () => {
      const res = await lowStock().expect(200);

      // default threshold is 5; mouse and keyboard have stock 10
      expect(res.body.threshold).toBe(5);
      expect(res.body.count).toBe(3);
      expect(res.body.data.map((p: { name: string }) => p.name)).toEqual([
        'Empty Box', // stock 0
        'Atlas', // stock 2, name breaks the tie
        'Novel',
      ]);
      expect(res.body.data[2]).toEqual({
        productId: books.id,
        name: 'Novel',
        slug: 'novel',
        category: 'Books',
        stock: 2,
      });
    });

    it('supports threshold, category and limit', async () => {
      const wide = await lowStock('?threshold=10').expect(200);
      expect(wide.body.count).toBe(5);

      const onlyBooks = await lowStock('?category=books').expect(200);
      expect(onlyBooks.body.data.map((p: { name: string }) => p.name)).toEqual(['Atlas', 'Novel']);

      const one = await lowStock('?limit=1').expect(200);
      expect(one.body.data).toHaveLength(1);
      expect(one.body.count).toBe(1);
    });

    it('rejects bad input', async () => {
      for (const qs of ['threshold=-1', 'threshold=abc', 'limit=0', 'limit=101', 'category=']) {
        await lowStock(`?${qs}`).expect(400);
      }
    });

    it('requires an admin', async () => {
      await http().get('/admin/stats/low-stock').expect(401);
      await http().get('/admin/stats/low-stock').set(bearer(customer)).expect(403);
    });

    it('treats SQL in the category filter as plain text', async () => {
      const attacks = ["x' OR '1'='1", "books' --", "'; DROP TABLE products; --"];

      for (const attack of attacks) {
        const res = await lowStock(`?category=${encodeURIComponent(attack)}`).expect(200);
        // nothing matches, and in particular "OR 1=1" does not return everything
        expect(res.body).toEqual({ threshold: 5, count: 0, data: [] });
      }

      // the products table survived
      const [{ total }] = await db.query(`SELECT COUNT(*) AS total FROM products`);
      expect(total).toBe(5);
    });
  });

  describe('GET /admin/stats/top-products', () => {
    it('ranks by units sold and skips cancelled orders', async () => {
      const res = await http().get('/admin/stats/top-products').set(bearer(admin)).expect(200);

      expect(res.body).toEqual([
        { productId: keyboard.id, name: 'Keyboard', slug: 'keyboard', unitsSold: 4, revenueCents: 20000 },
        { productId: mouse.id, name: 'Mouse', slug: 'mouse', unitsSold: 3, revenueCents: 3000 },
      ]);
    });

    it('respects limit and the from/to range', async () => {
      const one = await http().get('/admin/stats/top-products?limit=1').set(bearer(admin)).expect(200);
      expect(one.body).toHaveLength(1);

      const day = await http()
        .get('/admin/stats/top-products?from=2026-03-05&to=2026-03-05')
        .set(bearer(admin))
        .expect(200);
      expect(day.body).toEqual([
        { productId: keyboard.id, name: 'Keyboard', slug: 'keyboard', unitsSold: 3, revenueCents: 15000 },
      ]);
    });

    it('rejects bad input', async () => {
      for (const qs of ['limit=0', 'limit=51', 'limit=abc', 'from=nope']) {
        await http().get(`/admin/stats/top-products?${qs}`).set(bearer(admin)).expect(400);
      }
    });

    it('requires an admin', async () => {
      await http().get('/admin/stats/top-products').expect(401);
      await http().get('/admin/stats/top-products').set(bearer(customer)).expect(403);
    });
  });
});
