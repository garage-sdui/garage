// Every package other repos install must say where its files are and must not point at a workspace-only path.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const bad = [];
for (const dir of readdirSync('packages')) {
  const file = join('packages', dir, 'package.json');
  if (!existsSync(file)) continue;
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  if (pkg.private) continue;
  if (!pkg.version) bad.push(`${pkg.name}: no version`);
  if (!pkg.files?.length) bad.push(`${pkg.name}: no "files" list`);
  if (pkg.publishConfig?.registry === undefined) bad.push(`${pkg.name}: no publishConfig.registry`);
  for (const [name, spec] of Object.entries({ ...pkg.dependencies, ...pkg.peerDependencies })) {
    if (String(spec).startsWith('file:') || String(spec).startsWith('link:')) bad.push(`${pkg.name}: ${name} is ${spec}`);
  }
}
if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
console.log('✓ Every package is ready to publish.');
