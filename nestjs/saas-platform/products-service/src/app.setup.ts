import type { NestApplicationOptions } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AllExceptionsFilter } from './common/http-exception.filter.js';

// Shared by main.ts and the tests, so the tests run the app as it is served.

// Nest also parses form bodies by default. This API takes JSON only, like the
// Express service.
export const appOptions: NestApplicationOptions = { bodyParser: false };

export function configureApp(app: NestExpressApplication): void {
  app.useBodyParser('json');
  app.useGlobalFilters(new AllExceptionsFilter());
}
