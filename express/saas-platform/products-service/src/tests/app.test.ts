import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import prisma from '../lib/prisma.js';

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /health', () => {
  it('reports ok when the database answers', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'products-service' });
  });
});

it('answers unknown routes with 404 JSON', async () => {
  const res = await request(app).get('/nope');

  expect(res.status).toBe(404);
  expect(res.body).toEqual({ message: 'Route not found: GET /nope' });
});
