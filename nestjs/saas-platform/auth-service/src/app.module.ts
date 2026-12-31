import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module.js';
import { databaseConfig } from './database/database.config.js';
import { HealthModule } from './health/health.module.js';
import { TokensModule } from './tokens/tokens.module.js';

// Internal service: clients reach it through the gateway, which handles CORS,
// security headers and rate limits. This app only does auth.
@Module({
  imports: [
    TypeOrmModule.forRoot(databaseConfig()),
    HealthModule,
    TokensModule,
    AuthModule,
  ],
})
export class AppModule {}
