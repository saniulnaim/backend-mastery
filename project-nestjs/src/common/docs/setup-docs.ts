import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';

/**
 * API docs:
 * - `/docs`               Scalar API reference
 * - `/swagger`            Swagger UI
 * - `/swagger/openapi.json` raw OpenAPI document
 */
export function setupDocs(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Project NestJS API')
    .setDescription('Auth, categories, products, cart, orders and tasks.')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('swagger', app, document, {
    jsonDocumentUrl: 'swagger/openapi.json',
  });
  app.use('/docs', apiReference({ content: document }));
}
