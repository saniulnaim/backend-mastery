import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CategoriesModule } from './categories/categories.module.js';
import { databaseConfig } from './database/database.config.js';
import { HealthModule } from './health/health.module.js';
import { ProductsModule } from './products/products.module.js';

// Internal service: clients reach it through the gateway, which handles CORS,
// security headers and rate limits. This app only does categories and products.
@Module({
  imports: [
    TypeOrmModule.forRoot(databaseConfig()),
    HealthModule,
    CategoriesModule,
    ProductsModule,
  ],
})
export class AppModule {}
