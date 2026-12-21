// A team's folder under src/domains/<team>/ may import the platform's packages and its own files, and nothing
// else: not another team's folder and not the app. That keeps one team's change from reaching into another's.
//   node scripts/check-domain-imports.mjs        (from the app's folder)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { posix, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ALLOWED = [/^react($|\/)/, /^react-dom($|\/)/, /^react-native($|\/)/, /^next\//, /^@garage\/(?!cli($|\/))[a-z-]+($|\/)/];
/** A story only runs in Storybook and is never shipped, so it may import Storybook as well. */
const STORY = /\.stories\.[^./]+$/;
const STORYBOOK = [/^storybook($|\/)/, /^@storybook\//];
const FROM = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

/** Messages for every import in a team folder that leaves what it may use. Empty means fine. */
export function findViolations(files) {
  const problems = [];
  for (const { path, source } of files) {
    const folder = /^(src\/domains\/[^/]+)\//.exec(path)?.[1];
    if (!folder) continue;
    for (const [, spec] of source.matchAll(FROM)) {
      const ok = spec.startsWith('.') ? `${posix.normalize(posix.join(posix.dirname(path), spec))}/`.startsWith(`${folder}/`) : [...ALLOWED, ...(STORY.test(path) ? STORYBOOK : [])].some((rule) => rule.test(spec));
      if (!ok) problems.push(`${path}: imports "${spec}"; a team folder may import the platform's packages and its own files only`);
    }
  }
  return problems;
}

function read(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return read(full, base);
    return /\.(tsx?|jsx?|mjs)$/.test(name) ? [{ path: full.replaceAll('\\', '/'), source: readFileSync(full, 'utf8') }] : [];
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = findViolations(read('src/domains'));
  for (const p of found) console.error(`✗ ${p}`);
  if (found.length > 0) process.exit(1);
  console.log('✓ Each team folder imports the platform and itself only.');
}
