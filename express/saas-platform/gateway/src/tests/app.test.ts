import { request as httpRequest } from 'node:http';
import { text } from 'node:stream/consumers';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadConfig } from '../lib/config.js';
import { echo, startService } from './fake-service.js';

type Service = Awaited<ReturnType<typeof startService>>;

let up: Service;
let unhealthy: Service;
const DOWN = 'http://127.0.0.1:1';

beforeAll(async () => {
  up = await startService((req, res) => {
    res.setHeader('X-Powered-By', 'Express');
    void echo('up')(req, res);
  });
  unhealthy = await startService((_req, res) => {
    res.writeHead(503).end();
  });
});

afterAll(() => Promise.all([up.stop(), unhealthy.stop()]));

const gateway = (env: NodeJS.ProcessEnv = {}) =>
  createApp(loadConfig({ AUTH_SERVICE_URL: up.url, PRODUCTS_SERVICE_URL: up.url, ...env }));

describe('GET /health', () => {
  it('is ok when every service is', async () => {
    const res = await request(gateway()).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'ok',
      service: 'gateway',
      services: { 'auth-service': 'ok', 'products-service': 'ok' },
    });
  });

  it.each([
    ['is down', () => DOWN],
    ['reports a problem', () => unhealthy.url],
  ])('answers 503 and names the service that %s', async (_case, url) => {
    const res = await request(gateway({ PRODUCTS_SERVICE_URL: url() })).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      status: 'error',
      services: { 'auth-service': 'ok', 'products-service': 'unavailable' },
    });
  });
});

describe('headers', () => {
  it('adds security headers to forwarded responses and hides X-Powered-By', async () => {
    const res = await request(gateway()).get('/products');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('lets only the listed origins read responses', async () => {
    const app = gateway({ CORS_ORIGIN: 'http://a.test, http://b.test' });

    const allowed = await request(app).get('/products').set('Origin', 'http://b.test');
    const blocked = await request(app).get('/products').set('Origin', 'http://evil.test');

    expect(allowed.headers['access-control-allow-origin']).toBe('http://b.test');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers a preflight itself, allowing the Authorization header', async () => {
    const res = await request(gateway({ PRODUCTS_SERVICE_URL: DOWN }))
      .options('/products')
      .set('Origin', 'http://localhost:4200')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-headers']).toBe('authorization,content-type');
  });
});

describe('rate limits', () => {
  it('counts login and register together, and leaves other routes alone', async () => {
    const app = gateway({ AUTH_RATE_LIMIT: '2' });

    await request(app).post('/auth/login').send({}).expect(200);
    await request(app).post('/auth/register').send({}).expect(200);
    const blocked = await request(app)
      .post('/auth/login')
      .set('Origin', 'http://localhost:4200')
      .send({});

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ message: 'Too many attempts, try again later' });
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.headers['access-control-allow-origin']).toBe('http://localhost:4200');
    await request(app).get('/auth/me').expect(200);
  });

  // Express matches paths loosely, so these reach the same login route.
  it.each(['/auth/LOGIN', '/auth/login/', '/auth/login?x=1'])(
    'also counts %s as a login',
    async (url) => {
      const app = gateway({ AUTH_RATE_LIMIT: '1' });

      await request(app).post('/auth/login').send({}).expect(200);
      await request(app).post(url).send({}).expect(429);
    },
  );

  it('limits all forwarded requests, but not /health', async () => {
    const app = gateway({ RATE_LIMIT: '1' });

    await request(app).get('/products').expect(200);
    const blocked = await request(app).get('/categories');

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ message: 'Too many requests, try again later' });
    await request(app).get('/health').expect(200);
  });

  it('counts by the client IP a trusted proxy reports', async () => {
    const app = gateway({ RATE_LIMIT: '1', TRUST_PROXY_HOPS: '1' });
    const from = (ip: string) => request(app).get('/products').set('X-Forwarded-For', ip);

    await from('203.0.113.1').expect(200);
    await from('203.0.113.2').expect(200);
    await from('203.0.113.1').expect(429);
  });
});

describe('the client IP sent to the services', () => {
  it("is the real one, not the client's own X-Forwarded-For", async () => {
    const res = await request(gateway()).get('/products').set('X-Forwarded-For', '203.0.113.9');

    expect(res.body.forwardedFor).toMatch(/127\.0\.0\.1$/);
  });

  // The proxy library skips its proxyReq event for these. Sent with fake-service's
  // server and node:http, because supertest can't send an Expect header.
  it('is the real one for a request with an Expect header too', async () => {
    const server = await startService(gateway());
    try {
      const body = await new Promise<string>((resolve, reject) => {
        const req = httpRequest(
          `${server.url}/products`,
          { method: 'POST', headers: { Expect: '100-continue', 'X-Forwarded-For': '203.0.113.9' } },
          (res) => text(res).then(resolve, reject),
        );
        req.on('error', reject);
        req.on('continue', () => req.end('{}'));
      });

      expect(JSON.parse(body)).toMatchObject({ body: '{}', forwardedFor: '127.0.0.1' });
    } finally {
      await server.stop();
    }
  });

  it('is the one a trusted proxy reports, without what the client put before it', async () => {
    const res = await request(gateway({ TRUST_PROXY_HOPS: '1' }))
      .get('/products')
      .set('X-Forwarded-For', '198.51.100.1, 203.0.113.9');

    expect(res.body.forwardedFor).toBe('203.0.113.9');
  });
});
