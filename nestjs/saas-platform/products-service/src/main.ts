import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { appOptions, configureApp } from './app.setup.js';

const app = await NestFactory.create<NestExpressApplication>(
  AppModule,
  appOptions,
);
configureApp(app);

const port = Number(process.env.PORT) || 3022;

// Rejects if the port is taken, which stops the process with that error.
await app.listen(port);
new Logger('Bootstrap').log(
  `products-service running at http://localhost:${port}`,
);
