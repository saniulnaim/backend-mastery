import { createHash, createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// The private key signs tokens and never leaves this service. Other services
// get only the public keys (from GET /.well-known/jwks.json), so they can check
// a token but never make one.
//
// Private key: JWT_PRIVATE_KEY (the PEM itself, \n allowed for line breaks:
// handy in deployments) or else the file in JWT_PRIVATE_KEY_FILE (default
// keys/private.pem, written by `npm run keys`).
//
// Previous public key, optional: set for a while after changing the private
// key, so tokens signed with the old one stay valid until they expire. From
// JWT_PREVIOUS_PUBLIC_KEY when the private key is in a variable, or else from
// previous-public.pem next to the private key file.

/** An RSA public key as a JWK (RFC 7517), as served by the JWKS endpoint. */
export interface PublicJwk {
  kty: string;
  n: string;
  e: string;
  kid: string;
  alg: 'RS256';
  use: 'sig';
}

interface VerificationKey {
  publicKey: KeyObject;
  publicJwk: PublicJwk;
}

interface Keys {
  /** Signs every new token. */
  privateKey: KeyObject;
  /** Id of the signing key: goes in every token's header, so a verifier knows which key to use. */
  kid: string;
  /** Every key a token may be signed with, by kid: the current one, then the previous one if set. */
  accepted: Map<string, VerificationKey>;
}

let cached: Keys | undefined;

const unescape = (pem: string) => pem.replaceAll('\\n', '\n');

function loadPems(): { privatePem: string; previousPem: string | undefined } {
  const inline = process.env.JWT_PRIVATE_KEY;
  if (inline) {
    const previous = process.env.JWT_PREVIOUS_PUBLIC_KEY;
    return { privatePem: unescape(inline), previousPem: previous ? unescape(previous) : undefined };
  }

  const file = process.env.JWT_PRIVATE_KEY_FILE ?? 'keys/private.pem';
  let privatePem: string;
  try {
    privatePem = readFileSync(file, 'utf8');
  } catch {
    throw new Error(`No JWT private key: set JWT_PRIVATE_KEY, or run \`npm run keys\` to create ${file}`);
  }

  try {
    return { privatePem, previousPem: readFileSync(path.join(path.dirname(file), 'previous-public.pem'), 'utf8') };
  } catch (err) {
    // No file is the normal case. One that can't be read must not be ignored:
    // that would quietly log everyone out.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    return { privatePem, previousPem: undefined };
  }
}

// RFC 7638 thumbprint: SHA-256 of the key's required members in a fixed order.
// The same key always gets the same kid; a new key pair gets a new one.
function thumbprint(jwk: { e?: string | undefined; kty?: string | undefined; n?: string | undefined }): string {
  const canonical = JSON.stringify({ e: jwk.e, kty: jwk.kty, n: jwk.n });
  return createHash('sha256').update(canonical).digest('base64url');
}

function verificationKey(publicKey: KeyObject): VerificationKey {
  if (publicKey.asymmetricKeyType !== 'rsa') {
    throw new Error(`JWT keys must be RSA, got ${publicKey.asymmetricKeyType}`);
  }
  const jwk = publicKey.export({ format: 'jwk' });
  return {
    publicKey,
    publicJwk: {
      kty: jwk.kty as string,
      n: jwk.n as string,
      e: jwk.e as string,
      kid: thumbprint(jwk),
      alg: 'RS256',
      use: 'sig',
    },
  };
}

export function keys(): Keys {
  if (!cached) {
    const { privatePem, previousPem } = loadPems();
    const privateKey = createPrivateKey(privatePem);
    // The public half can always be derived from the private key.
    const current = verificationKey(createPublicKey(privateKey));
    const all = previousPem ? [current, verificationKey(createPublicKey(previousPem))] : [current];
    cached = {
      privateKey,
      kid: current.publicJwk.kid,
      accepted: new Map(all.map((key) => [key.publicJwk.kid, key])),
    };
  }
  return cached;
}
