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
