// Registers every component in src/domains/<team>/<Name>.tsx under `<team>.<Name>`, and lists their ids for
// server code (which must not import component code). Writes src/domains/index.ts and src/domains/ids.ts.
//   node scripts/domains-index.mjs [--kind web|native] [--check]
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HEADER = '// Made by scripts/domains-index.mjs from the folders in src/domains. Do not edit: run `npm run domains:index`.';

/** The two files, from the paths under src/domains (`vehicles/VinCard.tsx`). Same output whatever the order. */
export function generate(paths, kind) {
  const found = [...new Set(paths)]
    .map((p) => /^([a-z][a-z0-9-]*)\/([A-Z][A-Za-z0-9]*)\.tsx$/.exec(p))
    .filter(Boolean)
    .map(([, team, name]) => ({ team, name }))
    .sort((a, b) => `${a.team}.${a.name}`.localeCompare(`${b.team}.${b.name}`));
  const camel = (team) => team.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const local = (c) => `${camel(c.team)}${c.name}`;
  const index = [
    HEADER,
    `import { registerComponent } from '@garage/components-${kind === 'native' ? 'native' : 'web'}';`,
    ...found.map((c) => `import { ${c.name} as ${local(c)} } from './${c.team}/${c.name}';`),
    '',
    '/** Adds every team component to the app. Call once, before a screen is drawn. */',
    'export function registerDomains(): void {',
    ...found.map((c) => `  registerComponent('${c.team}.${c.name}', ${local(c)} as never);`),
    '}',
    '',
  ].join('\n');
  const ids = [HEADER, '/** The ids of the team components in this app, without their code: what server code sends as ctx.components. */', `export const DOMAIN_COMPONENT_IDS: readonly string[] = ${JSON.stringify(found.map((c) => `${c.team}.${c.name}.v1`))};`, ''].join('\n');
  return { index, ids };
}

function paths(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((t) => statSync(join(dir, t)).isDirectory()).flatMap((team) => readdirSync(join(dir, team)).map((f) => `${team}/${f}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const kind = args.includes('--kind') ? args[args.indexOf('--kind') + 1] : 'web';
  const dir = 'src/domains';
  const { index, ids } = generate(paths(dir), kind);
  mkdirSync(dir, { recursive: true });
  let stale = 0;
  for (const [file, text] of [['index.ts', index], ['ids.ts', ids]]) {
    const path = join(dir, file);
    if (args.includes('--check')) {
      if (!existsSync(path) || readFileSync(path, 'utf8') !== text) {
        console.error(`✗ ${path} is out of date. Run: npm run domains:index`);
        stale += 1;
      }
    } else writeFileSync(path, text);
  }
  if (stale) process.exit(1);
  console.log(args.includes('--check') ? '✓ The team components index is up to date.' : '✓ The team components index is written.');
}
