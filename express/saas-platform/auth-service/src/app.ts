import express from 'express';
import { keys } from './lib/keys.js';
import prisma from './lib/prisma.js';
import { errorHandler } from './middlewares/error-handler.js';
import authRoutes from './routes/auth.routes.js';

// Internal service: clients reach it through the gateway, which handles CORS,
// security headers and rate limits. This app only does auth.
const app = express();

app.use(express.json());

app.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', service: 'auth-service' });
  } catch {
    res.status(503).json({ status: 'error', service: 'auth-service', message: 'Database unavailable' });
  }
});

// The public keys, for services that verify our tokens (products-service reads
// it with jose's createRemoteJWKSet, which caches it and fetches again when a
// token names a new kid). Two keys for a while after a key change, otherwise one.
// Public by design: they can check a signature, not make one.
app.get('/.well-known/jwks.json', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ keys: [...keys().accepted.values()].map((key) => key.publicJwk) });
});

app.use('/auth', authRoutes);

app.use((req, res) => {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
});

app.use(errorHandler);

export default app;
