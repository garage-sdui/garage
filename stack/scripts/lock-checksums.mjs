// A lockfile records a checksum for every package. The platform's own (@garage/*) are built and published on
// each computer, so their bytes, and checksums, can differ from the ones on the computer that wrote the lockfile.
// For the length of an image build they are set to what this computer's registry holds, then put back. Versions
// do not change, and every other package is still checked against the lockfile.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lockedIn } from './check-versions.mjs';

const LOCKS = ['package-lock.json', 'pnpm-lock.yaml'];

/** The lockfile with the checksums in `sums` ("name@version" to checksum). Unchanged text when all already match. */
export function withChecksums(file, text, sums) {
  if (file.endsWith('.json')) {
    const lock = JSON.parse(text);
    let changed = false;
    for (const [path, entry] of Object.entries(lock.packages ?? {})) {
      const name = /node_modules\/(@garage\/[^/]+)$/.exec(path)?.[1];
      const sum = name && sums[`${name}@${entry.version}`];
      if (sum && entry.integrity !== sum) {
        entry.integrity = sum;
        changed = true;
      }
    }
    return changed ? `${JSON.stringify(lock, null, 2)}\n` : text;
  }
  return text.replace(/^( {2}'(@garage\/[a-z-]+@[^']+)':\r?\n {4}resolution: \{integrity: )[^},]+/gm, (all, start, id) => (sums[id] ? `${start}${sums[id]}` : all));
}

/** The checksum this computer's npm registry has for one version. */
export const fromRegistry = (registry) => async (name, version) => {
  const response = await fetch(`${registry}/${name.replace('/', '%2f')}`);
  if (!response.ok) throw new Error(`The npm registry at ${registry} does not have ${name} (${response.status}). Run: node scripts/stack.mjs build sdk`);
  const found = (await response.json()).versions?.[version]?.dist?.integrity;
  if (!found) throw new Error(`The npm registry at ${registry} does not have ${name}@${version}. Run: node scripts/stack.mjs build sdk`);
  return found;
};

/** Sets the repos' lockfiles to this registry's checksums. Returns the function that puts them back. */
export async function useLocalChecksums(root, repos, sumOf) {
  const files = repos.flatMap((repo) => LOCKS.map((lock) => join(root, repo, lock))).filter(existsSync).map((path) => ({ path, text: readFileSync(path, 'utf8') }));
  const sums = {};
  for (const { path, text } of files) {
    for (const [name, versions] of Object.entries(lockedIn(path, text))) {
      for (const version of versions) sums[`${name}@${version}`] ??= await sumOf(name, version);
    }
  }
  const changed = [];
  for (const file of files) {
    const next = withChecksums(file.path, file.text, sums);
    if (next === file.text) continue;
    writeFileSync(file.path, next);
    changed.push(file);
  }
  return () => {
    for (const { path, text } of changed.splice(0)) writeFileSync(path, text);
  };
}
