import { Controller, Get, Header } from '@nestjs/common';
import { KeysService, type PublicJwk } from './keys.service.js';

// The public keys, for services that verify our tokens (with jose's
// createRemoteJWKSet, which caches them and fetches again when a token names a
// new kid). Two keys for a while after a key change, otherwise one.
// Public by design: they can check a signature, not make one.
@Controller('.well-known/jwks.json')
export class JwksController {
  constructor(private readonly keys: KeysService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=300')
  jwks(): { keys: PublicJwk[] } {
    return {
      keys: [...this.keys.accepted.values()].map((key) => key.publicJwk),
    };
  }
}
