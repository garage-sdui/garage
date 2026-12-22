#!/usr/bin/env node
// Puts the Garage repos into one repository, each as a folder, for a place where only one is allowed. The stack
// runs the same from it. Only what is committed is copied, without the history of the parts.
//
//   node scripts/make-monorepo.mjs <new-folder>                 from github.com/garage-sdui
//   node scripts/make-monorepo.mjs <new-folder> --from <dir>    from repos already cloned side by side
//   node scripts/make-monorepo.mjs <new-folder> --org <name>    from another GitHub organisation
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// The separate repos as they were: their stack still calls the packages' folder sdk. This repository calls it
// platform-sdk, and has domain-fuel, which was never a repo of its own.
export const REPOS = ['sdk', 'graph', 'screens', 'web', 'mobile', 'domain-vehicles', 'domain-upkeep', 'domain-parts', 'stack'];

const git = (args, cwd) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr.trim()}`);
};

export function makeMonorepo({ dest, urlOf, author = [], say = () => {} }) {
  if (existsSync(dest) && readdirSync(dest).length > 0) throw new Error(`${dest} is not empty. Name a new folder.`);
  mkdirSync(dest, { recursive: true });
  for (const name of REPOS) {
    // --no-local so a clone from a folder copies only what is committed, the same as from a server.
    git(['-c', 'core.autocrlf=false', 'clone', '--quiet', '--no-local', '--depth', '1', urlOf(name), name], dest);
    rmSync(join(dest, name, '.git'), { recursive: true, force: true });
    say(`✓ ${name}`);
  }
  copyFileSync(join(dest, 'stack', 'monorepo', 'README.md'), join(dest, 'README.md'));
  writeFileSync(join(dest, '.gitignore'), 'node_modules/\n.DS_Store\n.env\n.env.*\n');
  writeFileSync(join(dest, '.gitattributes'), '* text=auto eol=lf\n*.png binary\n*.ttf binary\n*.tgz binary\n');
  git(['init', '--quiet', '-b', 'main'], dest);
  git(['add', '-A'], dest);
  git([...author, 'commit', '--quiet', '-m', 'Server-driven UI proof of concept: platform, apps, team domains and local stack'], dest);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const option = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
  const dest = args.find((a, i) => !a.startsWith('--') && !['--from', '--org'].includes(args[i - 1]));
  if (!dest) {
    console.error('Name the new folder: node scripts/make-monorepo.mjs ../garage-mono');
    process.exit(1);
  }
  const from = option('from');
  const org = option('org') ?? 'garage-sdui';
  try {
    makeMonorepo({ dest: resolve(dest), urlOf: (name) => (from ? resolve(from, name) : `https://github.com/${org}/${name}.git`), say: console.log });
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exit(1);
  }
  console.log(`\n✓ One repository in ${resolve(dest)}. Next:\n  cd ${dest}\n  git remote add origin <your repository>\n  git push -u origin main`);
}
