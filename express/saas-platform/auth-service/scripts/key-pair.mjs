import { generateKeyPairSync } from 'node:crypto';

export const PRIVATE_FILE = 'keys/private.pem';
export const PUBLIC_FILE = 'keys/public.pem';
export const PREVIOUS_FILE = 'keys/previous-public.pem';

export const newKeyPair = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
