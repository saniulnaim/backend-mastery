import { makePair } from './key-pairs.js';

// A fresh RSA key pair for every test file, so tests never need keys/ on disk.
const { privateKey, publicKey } = makePair();

process.env.JWT_PRIVATE_KEY = privateKey;
// Not used by the service itself; tests use it to check tokens the way other
// services will (with the public key only).
process.env.TEST_JWT_PUBLIC_KEY = publicKey;
