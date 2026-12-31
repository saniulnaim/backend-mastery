import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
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

// No route here takes an :id yet, so this one stands in for it.
@Controller('things')
class ThingsController {
  @Get(':id')
  find(@Param('id', ParseIntPipe) id: number) {
    return { id };
  }
}

let app: NestExpressApplication;

beforeAll(async () => {
  app = await createApp({ controllers: [ThingsController] });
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
    expect(res.body).toEqual({ status: 'ok', service: 'products-service' });
  });

  it('answers 503 when the database does not', async () => {
    vi.spyOn(app.get(DataSource), 'query').mockRejectedValue(
      new Error('connection refused'),
    );

    const res = await request(app.getHttpServer()).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'error',
      service: 'products-service',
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

  it.each([
    ['a bad id', '/things/abc', 'numeric string is expected'],
    ['a path that cannot be decoded', '/things/%FF', 'Failed to decode param'],
  ])('keeps the message of a 400 for %s', async (_name, path, message) => {
    const res = await request(app.getHttpServer()).get(path);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: expect.stringContaining(message) });
  });
});
