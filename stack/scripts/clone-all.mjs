#!/usr/bin/env node
// Clones the other Garage repos next to this one, so the stack finds them. Repos already there are left as they
// are (pulled with --pull). Domain repos are found by name, domain-*, so a team that joins later is cloned too.
//
//   node scripts/clone-all.mjs                 clone what is missing
//   node scripts/clone-all.mjs --pull          also pull the ones already there (fast-forward only)
//   node scripts/clone-all.mjs --org <name>    another GitHub organisation (default: the one this repo came from)
//   node scripts/clone-all.mjs --ssh           clone over SSH instead of HTTPS
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const stack = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workspace = resolve(stack, '..');
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const git = (gitArgs, cwd = workspace) => spawnSync('git', gitArgs, { cwd, encoding: 'utf8' });

/** The organisation this repo was cloned from: https://github.com/<org>/stack(.git) or git@github.com:<org>/stack.git. */
function originOrg() {
  const url = git(['remote', 'get-url', 'origin'], stack).stdout?.trim() ?? '';
  return /github\.com[/:]([^/]+)\/[^/]+?(\.git)?$/.exec(url)?.[1];
}

const org = option('org') ?? originOrg() ?? 'garage-sdui';
const ssh = args.includes('--ssh');
const pull = args.includes('--pull');
const urlOf = (name) => (ssh ? `git@github.com:${org}/${name}.git` : `https://github.com/${org}/${name}.git`);

// The platform repos, then every domain-* repo the organisation has (needs the GitHub CLI; without it, the known ones).
const platform = ['sdk', 'graph', 'screens', 'web', 'mobile'];
/** A repo whose folder has another name than the repo. */
const FOLDER = { sdk: 'platform-sdk' };
const known = ['domain-vehicles', 'domain-upkeep', 'domain-parts'];
function domainRepos() {
  const r = spawnSync('gh', ['repo', 'list', org, '--limit', '200', '--json', 'name', '--jq', '.[].name'], { encoding: 'utf8' });
  if (r.status !== 0) return known;
  return r.stdout.split('\n').map((s) => s.trim()).filter((n) => n.startsWith('domain-')).sort();
}

let failed = 0;
for (const name of [...platform, ...domainRepos()]) {
  const folder = FOLDER[name] ?? name;
  const dir = join(workspace, folder);
  if (existsSync(dir)) {
    if (!pull) {
      console.log(`· ${name} is already there`);
      continue;
    }
    const r = git(['pull', '--ff-only'], dir);
    console.log(r.status === 0 ? `✓ ${name} pulled` : `✗ ${name}: ${r.stderr.trim().split('\n').pop()}`);
    if (r.status !== 0) failed++;
    continue;
  }
  const r = git(['clone', urlOf(name), folder]);
  console.log(r.status === 0 ? `✓ ${name} cloned` : `✗ ${name}: ${r.stderr.trim().split('\n').pop()}`);
  if (r.status !== 0) failed++;
}
if (failed) process.exit(1);
console.log(`\nNext: node scripts/stack.mjs build, then node scripts/stack.mjs up (see README.md).`);
