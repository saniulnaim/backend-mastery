import { Module } from '@nestjs/common';
import { TokensService } from './tokens.service.js';

/** Import it in a module whose controllers use `@Auth()`. */
@Module({
  providers: [TokensService],
  exports: [TokensService],
})
export class AuthModule {}
