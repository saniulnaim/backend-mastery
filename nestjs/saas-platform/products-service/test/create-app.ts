import type { ModuleMetadata } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../src/app.module.js';
import { appOptions, configureApp } from '../src/app.setup.js';

/** The app as main.ts builds it, without listening on a port. `extra` adds test-only controllers and the modules they need. */
export async function createApp(
  extra: Pick<ModuleMetadata, 'controllers' | 'imports'> = {},
): Promise<NestExpressApplication> {
  const module = await Test.createTestingModule({
    controllers: extra.controllers ?? [],
    imports: [AppModule, ...(extra.imports ?? [])],
  }).compile();
  const app = module.createNestApplication<NestExpressApplication>(appOptions);
  configureApp(app);
  return app.init();
}
