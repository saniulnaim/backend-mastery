import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';

// The private key signs tokens and never leaves this service. Other services
// get only the public key, so they can check a token but never make one.
//
// Read from JWT_PRIVATE_KEY (the PEM itself, \n allowed for line breaks: handy
// in deployments) or else from the file in JWT_PRIVATE_KEY_FILE (default
// keys/private.pem, written by `npm run keys`).
let cached: { privateKey: KeyObject; publicKey: KeyObject } | undefined;

function loadPem(): string {
  const inline = process.env.JWT_PRIVATE_KEY;
  if (inline) return inline.replaceAll('\\n', '\n');

  const file = process.env.JWT_PRIVATE_KEY_FILE ?? 'keys/private.pem';
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(`No JWT private key: set JWT_PRIVATE_KEY, or run \`npm run keys\` to create ${file}`);
  }
}

export function keys(): { privateKey: KeyObject; publicKey: KeyObject } {
  if (!cached) {
    const privateKey = createPrivateKey(loadPem());
    // The public half can always be derived from the private key.
    cached = { privateKey, publicKey: createPublicKey(privateKey) };
  }
  return cached;
}
