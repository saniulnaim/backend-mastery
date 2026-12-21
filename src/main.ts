import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import { setupDocs } from './common/docs/setup-docs.js';
import { AllExceptionsFilter } from './common/filters/http-exception.filter.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });

  app.enableCors(); // the Angular frontend (another origin) calls /auth/* from the browser
  app.useGlobalFilters(new AllExceptionsFilter()); // সব HTTP route-এর জন্য global exception filter register
  setupDocs(app); // Scalar at /docs, Swagger UI at /swagger
  const port = process.env.PORT ?? 3001;
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`Server running on http://localhost:${port}`);
  logger.log(`Socket.IO listening on ws://localhost:${port}/socket.io/`);
  logger.log(`API docs: http://localhost:${port}/docs (Scalar), /swagger (Swagger UI)`);
}
await bootstrap();
