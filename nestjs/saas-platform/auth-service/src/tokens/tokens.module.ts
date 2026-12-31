import { Module } from '@nestjs/common';
import { JwksController } from './jwks.controller.js';
import { KeysService } from './keys.service.js';
import { TokensService } from './tokens.service.js';

@Module({
  controllers: [JwksController],
  providers: [KeysService, TokensService],
  exports: [TokensService],
})
export class TokensModule {}
