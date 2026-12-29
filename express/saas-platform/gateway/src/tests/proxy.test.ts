import type { RequestListener } from 'node:http';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadConfig } from '../lib/config.js';
import { echo, startService } from './fake-service.js';

const running: { stop: () => Promise<void> }[] = [];

const start = async (handler: RequestListener) => {
  const service = await startService(handler);
  running.push(service);
  return service;
};

const gateway = (authUrl: string, productsUrl: string) =>
  createApp(
    loadConfig({
      AUTH_SERVICE_URL: authUrl,
      PRODUCTS_SERVICE_URL: productsUrl,
      PROXY_TIMEOUT_MS: '300',
    }),
  );

beforeEach(() => {
  // Failed forwards are logged on purpose; keep the test output readable.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(running.splice(0).map((service) => service.stop()));
});

describe('forwarding', () => {
  const startBoth = async () => {
    const [auth, products] = await Promise.all([start(echo('auth')), start(echo('products'))]);
    return gateway(auth.url, products.url);
  };

  it.each([
    ['/auth/login', 'auth'],
    ['/products', 'products'],
    ['/products/7', 'products'],
    ['/products?page=2&q=red%20mug', 'products'],
    ['/categories/3', 'products'],
  ])('sends %s to the %s service, path unchanged', async (url, service) => {
    const res = await request(await startBoth()).get(url);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ service, url });
  });

  it('passes on the method, body and Authorization header', async () => {
    const res = await request(await startBoth())
      .post('/products')
      .set('Authorization', 'Bearer some-token')
      .send({ name: 'বই' });

    expect(res.body).toMatchObject({
      method: 'POST',
      authorization: 'Bearer some-token',
      body: JSON.stringify({ name: 'বই' }),
    });
  });

  it("returns the service's own error unchanged", async () => {
    const products = await start((_req, res) => {
      res.writeHead(409, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Category already exists' }));
    });

    const res = await request(gateway(products.url, products.url)).post('/categories').send({});

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: 'Category already exists' });
  });

  // The services' own /health and JWKS are internal, and a path that only
  // starts with the same letters belongs to no service.
  it.each(['/nope', '/products-old', '/.well-known/jwks.json', '/auth/../.well-known/jwks.json'])(
    'answers %s with 404 itself',
    async (url) => {
      const res = await request(await startBoth()).get(url);

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/^Route not found: GET /);
    },
  );
});

describe('when a service fails', () => {
  it('answers 502 if it is down, and keeps serving the other one', async () => {
    const [auth, products] = await Promise.all([start(echo('auth')), start(echo('products'))]);
    const app = gateway(auth.url, products.url);
    await products.stop();

    const down = await request(app).get('/products');
    const up = await request(app).get('/auth/me');

    expect(down.status).toBe(502);
    expect(down.body).toEqual({ message: 'products-service is unavailable' });
    expect(up.status).toBe(200);
  });

  it('answers 502 if it drops the connection', async () => {
    const auth = await start((req) => req.socket.destroy());

    const res = await request(gateway(auth.url, auth.url)).post('/auth/login').send({});

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ message: 'auth-service is unavailable' });
  });

  it('answers 504 if it takes too long', async () => {
    const auth = await start(() => {});

    const res = await request(gateway(auth.url, auth.url)).post('/auth/login').send({});

    expect(res.status).toBe(504);
    expect(res.body).toEqual({ message: 'auth-service took too long to respond' });
  });
});

describe('settings', () => {
  it('refuses a service URL that is not http(s)', () => {
    expect(() => loadConfig({ AUTH_SERVICE_URL: 'localhost:3011' })).toThrow(/AUTH_SERVICE_URL/);
  });
});
