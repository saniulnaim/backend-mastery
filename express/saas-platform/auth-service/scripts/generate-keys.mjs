// Writes a new RSA key pair for signing JWTs (RS256):
//   keys/private.pem  stays with auth-service (signs tokens)
//   keys/public.pem   for reference only: other services read the public key
//                     from GET /.well-known/jwks.json
// Refuses to overwrite existing keys: a new pair logs everyone out.
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

if (existsSync('keys/private.pem')) {
  console.error('keys/private.pem already exists. Delete keys/ first to make a new pair.');
  process.exit(1);
}

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

mkdirSync('keys', { recursive: true });
writeFileSync('keys/private.pem', privateKey, { mode: 0o600 });
writeFileSync('keys/public.pem', publicKey);
console.log('Wrote keys/private.pem and keys/public.pem');
