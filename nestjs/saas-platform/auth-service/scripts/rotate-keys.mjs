// Replaces the key pair without logging anyone out: the current public key
// becomes keys/previous-public.pem, and a new pair takes its place. The old
// private key is not kept. The steps around it are in the README.
import { createPublicKey } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { newKeyPair, PREVIOUS_FILE, PRIVATE_FILE, PUBLIC_FILE } from './key-pair.mjs';

if (!existsSync(PRIVATE_FILE)) {
  console.error(`No ${PRIVATE_FILE} to replace. Create the first pair with: npm run keys`);
  process.exit(1);
}

// Only one previous key is kept, so rotating again too soon would cut off the
// tokens signed with it.
if (existsSync(PREVIOUS_FILE)) {
  console.error(
    `${PREVIOUS_FILE} is still there from the last rotation. Delete it once auth-service has run ` +
      'with the new key for at least 15 minutes, then run this again.',
  );
  process.exit(1);
}

// Derived from the private key, so it is right even if public.pem is not.
const previousPublicKey = createPublicKey(readFileSync(PRIVATE_FILE, 'utf8')).export({
  type: 'spki',
  format: 'pem',
});
const { privateKey, publicKey } = newKeyPair();

// The old public key is saved before the private key is replaced, and the
// replacement is a rename, so stopping halfway never loses a key in use.
writeFileSync(`${PRIVATE_FILE}.new`, privateKey, { mode: 0o600 });
writeFileSync(PREVIOUS_FILE, previousPublicKey);
renameSync(`${PRIVATE_FILE}.new`, PRIVATE_FILE);
writeFileSync(PUBLIC_FILE, publicKey);

console.log(`Wrote a new ${PRIVATE_FILE}. The old public key is in ${PREVIOUS_FILE}.
Next:
  1. Restart auth-service. It signs with the new key and still accepts the old one.
  2. After at least 15 minutes, delete ${PREVIOUS_FILE} and restart it again.`);
