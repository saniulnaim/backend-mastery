import { createHash, createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';

/** An RSA public key as a JWK (RFC 7517), as served by the JWKS endpoint. */
export interface PublicJwk {
  kty: string;
  n: string;
  e: string;
  kid: string;
  alg: 'RS256';
  use: 'sig';
}
import { readFileSync } from 'node:fs';

// The private key signs tokens and never leaves this service. Other services
// get only the public key (from GET /.well-known/jwks.json), so they can check
// a token but never make one.
//
// Read from JWT_PRIVATE_KEY (the PEM itself, \n allowed for line breaks: handy
// in deployments) or else from the file in JWT_PRIVATE_KEY_FILE (default
// keys/private.pem, written by `npm run keys`).
interface SigningKeys {
  privateKey: KeyObject;
  publicKey: KeyObject;
  /** Key id: goes in every token's header and in the JWKS, so a verifier knows which key to use. */
  kid: string;
  /** The public key as a JWK, ready for the JWKS endpoint. */
  publicJwk: PublicJwk;
}

let cached: SigningKeys | undefined;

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

// RFC 7638 thumbprint: SHA-256 of the key's required members in a fixed order.
// The same key always gets the same kid; a new key pair gets a new one.
function thumbprint(jwk: { e?: string | undefined; kty?: string | undefined; n?: string | undefined }): string {
  const canonical = JSON.stringify({ e: jwk.e, kty: jwk.kty, n: jwk.n });
  return createHash('sha256').update(canonical).digest('base64url');
}

export function keys(): SigningKeys {
  if (!cached) {
    const privateKey = createPrivateKey(loadPem());
    // The public half can always be derived from the private key.
    const publicKey = createPublicKey(privateKey);
    const jwk = publicKey.export({ format: 'jwk' });
    const kid = thumbprint(jwk);
    cached = {
      privateKey,
      publicKey,
      kid,
      publicJwk: { kty: jwk.kty as string, n: jwk.n as string, e: jwk.e as string, kid, alg: 'RS256', use: 'sig' },
    };
  }
  return cached;
}
