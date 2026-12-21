// Builds this repo's image (the app in a browser) and pushes it to the image registry (locally a container on port 5001).
import { spawnSync } from 'node:child_process';

const ref = `${process.env.IMAGE_REGISTRY ?? 'localhost:5001'}/garage/mobile-web:${process.env.IMAGE_TAG ?? 'dev'}`;
for (const args of [['build', '-t', ref, '.'], ['push', ref]]) {
  const r = spawnSync('docker', args, { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log(`✓ ${ref}`);
