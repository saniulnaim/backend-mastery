import bcrypt from 'bcryptjs';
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

async function login(role: 'ADMIN' | 'CUSTOMER') {
  const email = `${role.toLowerCase()}@example.com`;
  await prisma.user.create({
    data: {
      email,
      name: role,
      role,
      passwordHash: await bcrypt.hash('password123', 10),
    },
  });
  const res = await api().post('/auth/login').send({ email, password: 'password123' });
  return res.body.token as string;
}

async function seedOrders() {
  const user = await prisma.user.create({
    data: { email: 'buyer@example.com', name: 'Buyer', passwordHash: 'x' },
  });
  const orders: [string, number, 'PAID' | 'PENDING' | 'CANCELLED'][] = [
    ['2026-03-01T09:00:00.000Z', 1000, 'PAID'],
    ['2026-03-01T18:30:00.000Z', 2500, 'PENDING'],
    ['2026-03-01T20:00:00.000Z', 9999, 'CANCELLED'], // excluded
    ['2026-03-03T10:00:00.000Z', 500, 'PAID'],
    ['2026-02-20T10:00:00.000Z', 700, 'PAID'], // outside the range below
  ];
  for (const [createdAt, totalCents, status] of orders) {
    await prisma.order.create({
      data: { userId: user.id, createdAt: new Date(createdAt), totalCents, status },
    });
  }
}

beforeEach(resetDatabase);
afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe('GET /admin/stats/sales-by-day', () => {
  it('groups orders per day, skips cancelled ones and sums revenue', async () => {
    const admin = await login('ADMIN');
    await seedOrders();

    const res = await api()
      .get('/admin/stats/sales-by-day?from=2026-03-01&to=2026-03-31')
      .set(bearer(admin));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
      totalOrders: 3,
      totalRevenueCents: 4000,
      data: [
        { date: '2026-03-01', orders: 2, revenueCents: 3500 },
        { date: '2026-03-03', orders: 1, revenueCents: 500 },
      ],
    });
  });

  it('returns an empty result when nothing matches', async () => {
    const admin = await login('ADMIN');
    const res = await api()
      .get('/admin/stats/sales-by-day?from=2020-01-01&to=2020-01-31')
      .set(bearer(admin));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.totalRevenueCents).toBe(0);
  });

  it('defaults to a 30-day window ending today', async () => {
    const admin = await login('ADMIN');
    const res = await api().get('/admin/stats/sales-by-day').set(bearer(admin));

    const days = (Date.parse(res.body.to) - Date.parse(res.body.from)) / 86_400_000;
    expect(res.status).toBe(200);
    expect(days).toBe(29);
  });

  it('validates the date range', async () => {
    const admin = await login('ADMIN');
    for (const qs of ['from=nope', 'from=2026-13-40', 'from=2026-03-10&to=2026-03-01']) {
      const res = await api().get(`/admin/stats/sales-by-day?${qs}`).set(bearer(admin));
      expect(res.status).toBe(400);
    }
  });

  it('is admin only', async () => {
    expect((await api().get('/admin/stats/sales-by-day')).status).toBe(401);
    const customer = await login('CUSTOMER');
    const res = await api().get('/admin/stats/sales-by-day').set(bearer(customer));
    expect(res.status).toBe(403);
  });
});

describe('GET /admin/stats/top-products', () => {
  async function seedSales() {
    const category = await prisma.category.create({ data: { name: 'Gadgets', slug: 'gadgets' } });
    const product = (name: string, priceCents: number) =>
      prisma.product.create({
        data: {
          name,
          slug: name.toLowerCase(),
          priceCents,
          stock: 100,
          categoryId: category.id,
        },
      });
    const mouse = await product('Mouse', 1000);
    const keyboard = await product('Keyboard', 5000);
    const lamp = await product('Lamp', 2000);
    const user = await prisma.user.create({
      data: { email: 'buyer@example.com', name: 'Buyer', passwordHash: 'x' },
    });

    const orders: [string, 'PAID' | 'CANCELLED', [typeof mouse, number][]][] = [
      ['2026-03-01T10:00:00.000Z', 'PAID', [[mouse, 3], [keyboard, 1]]],
      ['2026-03-05T10:00:00.000Z', 'PAID', [[mouse, 2], [lamp, 1]]],
      ['2026-03-06T10:00:00.000Z', 'CANCELLED', [[lamp, 50]]], // excluded
    ];
    for (const [createdAt, status, lines] of orders) {
      await prisma.order.create({
        data: {
          userId: user.id,
          status,
          createdAt: new Date(createdAt),
          totalCents: 0,
          items: {
            create: lines.map(([p, quantity]) => ({
              productId: p.id,
              name: p.name,
              unitPriceCents: p.priceCents,
              quantity,
            })),
          },
        },
      });
    }
    return { mouse, keyboard, lamp };
  }

  it('ranks products by units sold, skipping cancelled orders', async () => {
    const admin = await login('ADMIN');
    const { mouse, keyboard, lamp } = await seedSales();

    const res = await api().get('/admin/stats/top-products').set(bearer(admin));

    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { productId: mouse.id, name: 'Mouse', slug: 'mouse', unitsSold: 5, revenueCents: 5000 },
      { productId: keyboard.id, name: 'Keyboard', slug: 'keyboard', unitsSold: 1, revenueCents: 5000 },
      { productId: lamp.id, name: 'Lamp', slug: 'lamp', unitsSold: 1, revenueCents: 2000 },
    ]);
  });

  it('supports limit and a date range', async () => {
    const admin = await login('ADMIN');
    const { mouse } = await seedSales();

    const limited = await api().get('/admin/stats/top-products?limit=1').set(bearer(admin));
    expect(limited.body).toHaveLength(1);
    expect(limited.body[0].productId).toBe(mouse.id);

    const ranged = await api()
      .get('/admin/stats/top-products?from=2026-03-05&to=2026-03-05')
      .set(bearer(admin));
    expect(ranged.body.map((r: { name: string }) => r.name)).toEqual(['Mouse', 'Lamp']);
    expect(ranged.body[0].unitsSold).toBe(2);
  });

  it('returns an empty list when there are no sales', async () => {
    const admin = await login('ADMIN');
    const res = await api().get('/admin/stats/top-products').set(bearer(admin));
    expect(res.body).toEqual([]);
  });

  it('validates input and is admin only', async () => {
    const admin = await login('ADMIN');
    for (const qs of ['limit=0', 'limit=51', 'from=bad', 'from=2026-03-10&to=2026-03-01']) {
      const res = await api().get(`/admin/stats/top-products?${qs}`).set(bearer(admin));
      expect(res.status).toBe(400);
    }

    expect((await api().get('/admin/stats/top-products')).status).toBe(401);
    const customer = await login('CUSTOMER');
    const res = await api().get('/admin/stats/top-products').set(bearer(customer));
    expect(res.status).toBe(403);
  });
});

describe('GET /admin/stats/low-stock', () => {
  async function seedStock() {
    const books = await prisma.category.create({ data: { name: 'Books', slug: 'books' } });
    const toys = await prisma.category.create({ data: { name: 'Toys', slug: 'toys' } });
    const add = (name: string, stock: number, categoryId: number) =>
      prisma.product.create({
        data: { name, slug: name.toLowerCase(), priceCents: 100, stock, categoryId },
      });
    await add('Atlas', 2, books.id);
    await add('Novel', 0, books.id);
    await add('Puzzle', 5, toys.id);
    await add('Robot', 6, toys.id); // above the default threshold
  }

  it('lists products at or below the threshold, lowest stock first', async () => {
    const admin = await login('ADMIN');
    await seedStock();

    const res = await api().get('/admin/stats/low-stock').set(bearer(admin));

    expect(res.status).toBe(200);
    expect(res.body.threshold).toBe(5);
    expect(res.body.count).toBe(3);
    expect(res.body.data.map((r: { name: string; stock: number; category: string }) => [r.name, r.stock, r.category])).toEqual([
      ['Novel', 0, 'Books'],
      ['Atlas', 2, 'Books'],
      ['Puzzle', 5, 'Toys'],
    ]);
  });

  it('supports threshold, category and limit', async () => {
    const admin = await login('ADMIN');
    await seedStock();

    const wide = await api().get('/admin/stats/low-stock?threshold=10').set(bearer(admin));
    expect(wide.body.count).toBe(4);

    const books = await api().get('/admin/stats/low-stock?category=books').set(bearer(admin));
    expect(books.body.data.map((r: { name: string }) => r.name)).toEqual(['Novel', 'Atlas']);

    const one = await api().get('/admin/stats/low-stock?limit=1').set(bearer(admin));
    expect(one.body.data).toHaveLength(1);
  });

  it('treats a malicious category value as plain text', async () => {
    const admin = await login('ADMIN');
    await seedStock();

    const res = await api()
      .get('/admin/stats/low-stock')
      .query({ category: "' OR '1'='1" })
      .set(bearer(admin));

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(0); // no category has that slug; nothing leaks
  });

  it('validates input and is admin only', async () => {
    const admin = await login('ADMIN');
    for (const qs of ['threshold=-1', 'threshold=abc', 'limit=0', 'limit=101']) {
      const res = await api().get(`/admin/stats/low-stock?${qs}`).set(bearer(admin));
      expect(res.status).toBe(400);
    }

    expect((await api().get('/admin/stats/low-stock')).status).toBe(401);
    const customer = await login('CUSTOMER');
    const res = await api().get('/admin/stats/low-stock').set(bearer(customer));
    expect(res.status).toBe(403);
  });
});
