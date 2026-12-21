// Builds this repo's image (the app in a browser) and pushes it to the image registry (locally a container on port 5001).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

// A network that inspects HTTPS: its certificate goes into the build, and its fingerprint marks the layers that used it.
const ca = process.env.NODE_EXTRA_CA_CERTS;
const certs = ca && existsSync(ca) ? ['--secret', `id=extra_ca,src=${ca}`, '--build-arg', `EXTRA_CA=${createHash('sha256').update(readFileSync(ca)).digest('hex').slice(0, 12)}`] : [];

const ref = `${process.env.IMAGE_REGISTRY ?? 'localhost:5001'}/garage/mobile-web:${process.env.IMAGE_TAG ?? 'dev'}`;
for (const args of [['build', ...certs, '-t', ref, '.'], ['push', ref]]) {
  const r = spawnSync('docker', args, { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log(`✓ ${ref}`);
