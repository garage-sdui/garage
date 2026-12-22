#!/usr/bin/env node
// Every repo must ask for, and lock, the platform packages as the sdk has them now: a fresh computer's npm
// registry holds only those, so an older pin installs on the machine that made it and nowhere else.
//
//   node scripts/check-versions.mjs           say what is out of step
//   node scripts/check-versions.mjs --write   set the ranges to the current versions (then install in each repo)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function lockedIn(file, text) {
  const found = {};
  const add = (name, version) => {
    if (!(found[name] ??= []).includes(version)) found[name].push(version);
  };
  if (file.endsWith('.json')) {
    for (const [path, entry] of Object.entries(JSON.parse(text).packages ?? {})) {
      const name = /node_modules\/(@garage\/[^/]+)$/.exec(path)?.[1];
      if (name && entry.version) add(name, entry.version);
    }
  } else for (const m of text.matchAll(/^ {2}'?(@garage\/[a-z-]+)@([0-9][0-9A-Za-z.-]*)/gm)) add(m[1], m[2]);
  return found;
}

export function versionProblems(current, repos) {
  return repos.flatMap(({ name, ranges, locked }) => [
    ...Object.entries(ranges).filter(([pkg, range]) => current[pkg] && range !== `^${current[pkg]}`).map(([pkg, range]) => `${name}: ${pkg} is asked for as ${range}; the sdk has ${current[pkg]}`),
    ...Object.entries(locked).flatMap(([pkg, versions]) => versions.filter((v) => current[pkg] && v !== current[pkg]).map((v) => `${name}: ${pkg} is locked at ${v}; the sdk has ${current[pkg]}`)),
  ]);
}

/** Does a pnpm workspace let our own packages in at once? By default pnpm refuses anything published in the last day. */
export const excludesPlatform = (workspaceYaml) => /^\s*- ['"]@garage\/\*['"]\s*$/m.test(workspaceYaml);

export const withCurrent = (text, current) => text.replace(/("(@garage\/[a-z-]+)": ")\^[0-9][0-9A-Za-z.-]*"/g, (all, start, name) => (current[name] ? `${start}^${current[name]}"` : all));

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const packagesIn = (dir) => (existsSync(dir) ? readdirSync(dir).map((d) => join(dir, d, 'package.json')).filter(existsSync) : []);

export function current(root = workspace) {
  return Object.fromEntries(packagesIn(join(root, 'platform-sdk', 'packages')).map(readJson).map((j) => [j.name, j.version]));
}

/** The repos that install the platform's packages, with their package files. */
function consumers(root = workspace) {
  return readdirSync(root).filter((d) => ['graph', 'screens', 'web', 'mobile'].includes(d) || d.startsWith('domain-')).map((name) => {
    const files = [join(root, name, 'package.json'), ...packagesIn(join(root, name, 'apps'))].filter(existsSync);
    const lock = ['package-lock.json', 'pnpm-lock.yaml'].map((f) => join(root, name, f)).find(existsSync);
    const ranges = {};
    for (const file of files) {
      const json = readJson(file);
      for (const [pkg, range] of Object.entries({ ...json.dependencies, ...json.devDependencies })) if (pkg.startsWith('@garage/')) ranges[pkg] = ranges[pkg] && ranges[pkg] !== `^${current(root)[pkg]}` ? ranges[pkg] : range;
    }
    return { name, files, ranges, locked: lock ? lockedIn(lock, readFileSync(lock, 'utf8')) : {} };
  });
}

export function check(root = workspace) {
  const repos = consumers(root);
  const refused = repos.flatMap(({ name }) => {
    const file = join(root, name, 'pnpm-workspace.yaml');
    return existsSync(file) && !excludesPlatform(readFileSync(file, 'utf8')) ? [`${name}: pnpm-workspace.yaml must list '@garage/*' under minimumReleaseAgeExclude, or a new computer cannot install them for a day`] : [];
  });
  return [...versionProblems(current(root), repos), ...refused];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--write')) {
    const now = current();
    for (const { files } of consumers()) for (const file of files) writeFileSync(file, withCurrent(readFileSync(file, 'utf8'), now));
    console.log('✓ Ranges set to the current versions. Now install in each repo, so its lockfile follows.');
  } else {
    const problems = check();
    for (const p of problems) console.error(`✗ ${p}`);
    if (problems.length > 0) process.exit(1);
    console.log('✓ Every repo asks for and locks the platform packages as they are now.');
  }
}
