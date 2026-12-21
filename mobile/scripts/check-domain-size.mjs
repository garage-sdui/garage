// How much code each team ships. A team folder under src/domains/<team>/ is bundled on its own, minified, with
// the platform (react, the app's framework, @garage/* packages) left out, and its gzipped size is held to a
// budget. A team that needs more asks for it in domains.budget.json, a file the platform team reviews.
//   node scripts/check-domain-size.mjs        (from the app's folder)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const BUDGET_FILE = 'domains.budget.json';
const BUILT_IN_DEFAULT = 20 * 1024;
const CODE = /\.(tsx?|jsx?|mjs)$/;
const NOT_SHIPPED = /\.(test|spec|stories)\.[^.]+$/;
/** The platform's code is shared by every team, so it is no team's cost. */
const PLATFORM = ['react', 'react/*', 'react-dom', 'react-dom/*', 'react-native', 'react-native/*', 'next', 'next/*', 'expo', 'expo/*', 'expo-*', '@garage/*'];

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

/** The budget: `{ default, teams }`, in gzipped bytes. A missing file means the built-in default. */
export function readBudget(path = BUDGET_FILE) {
  if (!existsSync(path)) return { default: BUILT_IN_DEFAULT };
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const whole = (value) => Number.isInteger(value) && value > 0;
  const budget = { default: raw.default ?? BUILT_IN_DEFAULT, ...(raw.teams && { teams: raw.teams }) };
  if (!whole(budget.default)) throw new Error(`${path}: "default" must be a positive whole number of bytes`);
  for (const [team, bytes] of Object.entries(budget.teams ?? {})) if (!whole(bytes)) throw new Error(`${path}: the budget for "${team}" must be a positive whole number of bytes`);
  return budget;
}

/** Messages for every team over its budget. Empty means fine. */
export function overBudget(sizes, budget) {
  return Object.entries(sizes).flatMap(([team, bytes]) => {
    const allowed = budget.teams?.[team] ?? budget.default;
    return bytes > allowed ? [`src/domains/${team}: ${kb(bytes)} gzipped, over its budget of ${kb(allowed)}. Make it smaller, or ask the platform team to raise the budget in ${BUDGET_FILE}.`] : [];
  });
}

function filesOf(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return filesOf(full);
    return CODE.test(name) && !NOT_SHIPPED.test(name) ? [full] : [];
  });
}

/** The gzipped size of each team folder under `root`, by team name. */
export async function measure(root = 'src/domains') {
  if (!existsSync(root)) return {};
  const { build } = await import('esbuild');
  const sizes = {};
  for (const team of readdirSync(root).filter((name) => statSync(join(root, name)).isDirectory())) {
    const files = filesOf(join(root, team));
    if (files.length === 0) {
      sizes[team] = 0;
      continue;
    }
    const entry = files.map((file) => `export * from ${JSON.stringify(`./${file.slice(join(root, team).length + 1).replaceAll('\\', '/')}`)};`).join('\n');
    const result = await build({
      stdin: { contents: entry, resolveDir: join(root, team), loader: 'ts' },
      bundle: true,
      minify: true,
      write: false,
      format: 'esm',
      platform: 'neutral',
      jsx: 'automatic',
      external: PLATFORM,
      loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl' },
      logLevel: 'silent',
    });
    sizes[team] = gzipSync(result.outputFiles[0].contents).length;
  }
  return sizes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sizes = await measure();
  const budget = readBudget();
  for (const [team, bytes] of Object.entries(sizes)) console.log(`  ${team.padEnd(12)} ${kb(bytes).padStart(9)} of ${kb(budget.teams?.[team] ?? budget.default)}`);
  const found = overBudget(sizes, budget);
  for (const p of found) console.error(`✗ ${p}`);
  if (found.length > 0) process.exit(1);
  console.log('✓ Every team folder is within its size budget.');
}
