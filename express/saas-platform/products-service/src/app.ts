import express from 'express';
import prisma from './lib/prisma.js';
import { errorHandler } from './middlewares/error-handler.js';
import categoryRoutes from './routes/category.routes.js';
import productRoutes from './routes/product.routes.js';

// Internal service: clients reach it through the gateway, which handles CORS,
// security headers and rate limits. This app only does categories and products.
const app = express();

app.use(express.json());

app.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', service: 'products-service' });
  } catch {
    res.status(503).json({ status: 'error', service: 'products-service', message: 'Database unavailable' });
  }
});

app.use('/categories', categoryRoutes);
app.use('/products', productRoutes);

app.use((req, res) => {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
});

app.use(errorHandler);

export default app;
