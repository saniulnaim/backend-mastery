import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { Config } from './lib/config.js';
import { errorHandler } from './middlewares/error-handler.js';
import { proxyTo } from './middlewares/proxy.js';
import { authRateLimit, generalRateLimit } from './middlewares/rate-limit.js';
import { health } from './routes/health.js';

// The only service clients talk to. It doesn't check tokens: the Authorization
// header is passed on, and each service verifies it itself.
export const createApp = (config: Config) => {
  const app = express();

  // Which address req.ip is, and so whom the rate limits count.
  app.set('trust proxy', config.TRUST_PROXY_HOPS);

  app.use(helmet());
  // Before the rate limits, so a browser can read a 429 too.
  app.use(cors({ origin: config.CORS_ORIGIN }));

  // Before the rate limits, so monitoring never gets a 429.
  app.get(
    '/health',
    health({
      'auth-service': config.AUTH_SERVICE_URL,
      'products-service': config.PRODUCTS_SERVICE_URL,
    }),
  );

  app.use(generalRateLimit(config.RATE_LIMIT));
  // One limiter for both paths, so they share a count.
  app.post(['/auth/login', '/auth/register'], authRateLimit(config.AUTH_RATE_LIMIT));

  app.use(
    proxyTo({
      service: 'auth-service',
      target: config.AUTH_SERVICE_URL,
      prefixes: ['/auth'],
      timeoutMs: config.PROXY_TIMEOUT_MS,
    }),
  );
  app.use(
    proxyTo({
      service: 'products-service',
      target: config.PRODUCTS_SERVICE_URL,
      prefixes: ['/products', '/categories'],
      timeoutMs: config.PROXY_TIMEOUT_MS,
    }),
  );

  app.use((req, res) => {
    res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
  });

  app.use(errorHandler);

  return app;
};
