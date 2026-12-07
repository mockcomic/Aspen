#!/usr/bin/env node
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PUB = join(here, '..', 'src', 'main', 'update-key.pub.pem');
const PRIV = process.env.ASPEN_SIGNING_KEY || join(homedir(), '.aspen', 'update-signing.key');
const force = process.argv.includes('--force');

const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});

for (const [label, p] of [['public', PUB], ['private', PRIV]]) {
  if (existsSync(p) && !force) {
    console.error(`${label} key already exists: ${p} (use --force to replace)`);
    process.exit(1);
  }
}
mkdirSync(dirname(PRIV), { recursive: true });
writeFileSync(PUB, publicKey, 'utf8');
writeFileSync(PRIV, privateKey, { encoding: 'utf8', mode: 0o600 });
console.log('public key (commit this):      ' + PUB);
console.log('private key (keep it OUTSIDE ' + join(here, '..') + '): ' + PRIV);
