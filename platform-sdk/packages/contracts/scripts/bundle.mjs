// Gathers every contract file under platform-sdk/contracts into dist/contracts.json, checks the set, and writes the
// props types the apps import. Runs after tsc, so it can use the built package.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkContracts, generateTypes } from '../dist/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..', 'contracts');
const all = [];
for (const ns of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  for (const file of readdirSync(join(root, ns)).filter((f) => f.endsWith('.json')).sort()) {
    const contract = JSON.parse(readFileSync(join(root, ns, file), 'utf8'));
    if (`${ns}.${file.replace(/\.json$/, '')}` !== contract.id) {
      throw new Error(`contracts/${ns}/${file} holds "${contract.id}"; the file name must be <Name>.v<major>.json inside the namespace folder`);
    }
    all.push(contract);
  }
}
// contracts/released.json is what the last release held. A change may only add to it (optional props, new
// components); anything else is a new major version. `pnpm contracts:release` writes it, after a release.
const releasedFile = join(root, 'released.json');
const previous = existsSync(releasedFile) ? JSON.parse(readFileSync(releasedFile, 'utf8')) : [];
const problems = checkContracts(all, previous);
if (problems.length > 0) throw new Error(`The contracts are not valid:\n  ${problems.join('\n  ')}`);
mkdirSync(join(here, '..', 'dist'), { recursive: true });
writeFileSync(join(here, '..', 'dist', 'contracts.json'), `${JSON.stringify(all, null, 2)}\n`);
writeFileSync(join(here, '..', 'dist', 'data.js'), `export const contracts = ${JSON.stringify(all)};\n`);
writeFileSync(join(here, '..', 'dist', 'props.d.ts'), generateTypes(all));
if (process.argv.includes('--snapshot')) writeFileSync(releasedFile, `${JSON.stringify(all, null, 2)}\n`);
console.log(`contracts: ${all.length} bundled${process.argv.includes('--snapshot') ? ', and written as the released set' : ''}`);
