import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createApp } from './create-app.js';

let app: NestExpressApplication;

beforeAll(async () => {
  app = await createApp();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await app.close();
});

describe('GET /health', () => {
  it('reports ok when the database answers', async () => {
    const res = await request(app.getHttpServer()).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'auth-service' });
  });

  it('answers 503 when the database does not', async () => {
    vi.spyOn(app.get(DataSource), 'query').mockRejectedValue(
      new Error('connection refused'),
    );

    const res = await request(app.getHttpServer()).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'error',
      service: 'auth-service',
      message: 'Database unavailable',
    });
  });
});

describe('errors', () => {
  it('answers unknown routes with 404 JSON', async () => {
    const res = await request(app.getHttpServer()).get('/nope?a=1');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: 'Route not found: GET /nope?a=1' });
  });

  it('answers malformed JSON with 400', async () => {
    const res = await request(app.getHttpServer())
      .post('/health')
      .set('Content-Type', 'application/json')
      .send('{"email": ');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: 'Invalid JSON body' });
  });
});
