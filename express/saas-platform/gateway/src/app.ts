import express from 'express';
import type { Config } from './lib/config.js';
import { errorHandler } from './middlewares/error-handler.js';
import { proxyTo } from './middlewares/proxy.js';

// The only service clients talk to. It doesn't check tokens: the Authorization
// header is passed on, and each service verifies it itself.
export const createApp = (config: Config) => {
  const app = express();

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
