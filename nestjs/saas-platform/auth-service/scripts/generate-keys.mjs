// Writes the first RSA key pair for signing JWTs (RS256):
//   keys/private.pem  stays with auth-service (signs tokens)
//   keys/public.pem   for reference only: other services read the public key
//                     from GET /.well-known/jwks.json
// Refuses to overwrite existing keys: that would log everyone out. To change
// them, use `npm run keys:rotate`.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { newKeyPair, PRIVATE_FILE, PUBLIC_FILE } from './key-pair.mjs';

if (existsSync(PRIVATE_FILE)) {
  console.error(`${PRIVATE_FILE} already exists. To change the key pair, run: npm run keys:rotate`);
  process.exit(1);
}

const { privateKey, publicKey } = newKeyPair();

mkdirSync('keys', { recursive: true });
writeFileSync(PRIVATE_FILE, privateKey, { mode: 0o600 });
writeFileSync(PUBLIC_FILE, publicKey);
console.log(`Wrote ${PRIVATE_FILE} and ${PUBLIC_FILE}`);
