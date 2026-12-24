import { generateKeyPairSync } from 'node:crypto';

// A fresh RSA key pair for every test run, so tests never need keys/ on disk.
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

process.env.JWT_PRIVATE_KEY = privateKey;
// Not used by the service itself; tests use it to check tokens the way
// products-service will (with the public key only).
process.env.TEST_JWT_PUBLIC_KEY = publicKey;
