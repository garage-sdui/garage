#!/usr/bin/env node
// Runs the whole product on this computer, from the images the repos build.
//
//   node scripts/stack.mjs check          a few seconds: Docker, the network and the certificate (build does it first)
//   node scripts/stack.mjs infra          start the npm registry and the image registry
//   node scripts/stack.mjs build [repo…]  publish the packages and build and push the images (all repos, or the ones named)
//   node scripts/stack.mjs up             start everything, and wait until it is ready (--envs also starts staging and production screens)
//   node scripts/stack.mjs dev [repo…]    the same, with live changes in the repos named (all, if none are)
//   node scripts/stack.mjs debug [repo…]  dev, plus the calls between services in the logs and debugger ports
//   node scripts/stack.mjs refresh <repo> build one repo again and replace only its containers
//   node scripts/stack.mjs install <repo> install its packages on this computer, for running that repo outside Docker (after build)
//   node scripts/stack.mjs down           stop everything (data stays)
//   node scripts/stack.mjs reset          stop everything and delete its data
//   node scripts/stack.mjs status         what is running
//   node scripts/stack.mjs logs [service]
//   node scripts/stack.mjs repos          which repos were found, and what each one starts
//
// The repos sit next to this one (../graph, ../web, ../domain-vehicles, …). A repo takes part by having a
// deploy/compose.yml; a new domain repo is found by its name, domain-*, so joining needs no change here.
// For dev and debug a repo may also have deploy/compose.dev.yml, laid over the first.
//
// --debug on up or dev prints the calls services make to each other (graphql, the default; http; or all):
// node scripts/stack.mjs dev --debug=all.
// --logs on dev or debug shows the logs of the services being watched in the same terminal: node scripts/stack.mjs dev web --logs.
import { spawn, spawnSync } from 'node:child_process';
import { check as checkVersions } from './check-versions.mjs';
import { fromRegistry, useLocalChecksums } from './lock-checksums.mjs';
import { studioRepo } from './studio-repos.mjs';
import { extraCa } from './certs.mjs';
import { preflight, thisComputer } from './preflight.mjs';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const stack = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workspace = resolve(stack, '..');
const win = process.platform === 'win32';
// npm and npx are scripts on Windows and need a shell; docker is a program, and a shell would read the | in its arguments.
const shellFor = (command) => win && ['npm', 'npx'].includes(command);
const project = 'garage';

/** The order matters for build: packages first, then what installs them. */
const platformRepos = ['platform-sdk', 'graph', 'screens', 'web', 'mobile'];
const repoNames = () => {
  const domains = readdirSync(workspace).filter((d) => d.startsWith('domain-') && existsSync(join(workspace, d, 'package.json'))).sort();
  return [...platformRepos, ...domains].filter((name) => existsSync(join(workspace, name)));
};
const deployFile = (name) => join(workspace, name, 'deploy', 'compose.yml');
const devFile = (name) => join(workspace, name, 'deploy', 'compose.dev.yml');
/** The repos whose deploy/compose.dev.yml is laid over their deploy/compose.yml (dev and debug only). */
let live = new Set();

// A repo's compose.dev.yml names its own files by ${REPO_<NAME>}: REPO_GRAPH, REPO_DOMAIN_VEHICLES, …
// The playground's own folder, mounted into its container.
process.env.GARAGE_LOCAL_DIR = join(stack, 'local').replace(/\\/g, '/');
for (const name of repoNames()) process.env[`REPO_${name.toUpperCase().replace(/-/g, '_')}`] = join(workspace, name).replace(/\\/g, '/');
const run = (command, args, options = {}) => {
  const r = spawnSync(command, args, { stdio: 'inherit', shell: shellFor(command), ...options });
  if (r.status !== 0) {
    console.error(`✗ ${command} ${args.join(' ')} failed${options.cwd ? ` in ${options.cwd}` : ''}`);
    process.exit(r.status ?? 1);
  }
};
const capture = (command, args, options = {}) => spawnSync(command, args, { encoding: 'utf8', shell: shellFor(command), ...options });

/**
 * What each kind of person may do in a domain's own area. A real identity provider decides that; the stand-in used
 * here is told by the stack, from each domain repo's deploy/permissions.json: {"manager": ["parts:read"], …}.
 */
function permissionsFile() {
  const merged = {};
  for (const name of repoNames()) {
    const file = join(workspace, name, 'deploy', 'permissions.json');
    if (!existsSync(file)) continue;
    for (const [role, list] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) merged[role] = [...new Set([...(merged[role] ?? []), ...list])];
  }
  const out = join(stack, '.generated', 'permissions.yml');
  mkdirSync(dirname(out), { recursive: true });
  // A JSON string is a valid YAML string, so no quote in a permission can break the file; $$ keeps compose from
  // reading a $ as a variable.
  const value = JSON.stringify(JSON.stringify(merged)).replaceAll('$', '$$$$');
  writeFileSync(out, `# Made by scripts/stack.mjs from the repos' deploy/permissions.json. Do not edit.\nservices:\n  identity:\n    environment:\n      GARAGE_EXTRA_PERMISSIONS: ${value}\n`);
  return out;
}

/** A copy of each domain repo, for the Studio to commit on a branch in (it has no GitHub here). Made once, from the folder next to this one. */
function studioClones() {
  const dir = join(stack, '.generated', 'repos');
  mkdirSync(dir, { recursive: true });
  for (const name of repoNames().filter((n) => n.startsWith('domain-') && !existsSync(join(dir, n, '.git')))) studioRepo(join(workspace, name), join(dir, name));
  process.env.GARAGE_REPOS_DIR = dir;
}

/** The whole docker command for a compose call, so one can be run apart from the others. */
function composeArgs(...args) {
  studioClones();
  const repos = repoNames().filter((n) => existsSync(deployFile(n)));
  const files = [
    '-f', join(stack, 'compose', 'base.yml'),
    ...repos.flatMap((n) => ['-f', deployFile(n), ...(live.has(n) && existsSync(devFile(n)) ? ['-f', devFile(n)] : [])]),
    '-f', permissionsFile(),
  ];
  // The staging and production screen services are off unless asked for (--envs); down and status always include them.
  const profile = [...(process.env.GARAGE_ENVS === '1' ? ['--profile', 'envs'] : []), ...(hasPlayground() ? ['--profile', 'playground'] : [])];
  return ['compose', '-p', project, '--project-directory', stack, ...profile, ...files, ...args];
}

function compose(...args) {
  return run('docker', composeArgs(...args));
}

/** The playground needs the packages in stack/local on this computer: its container only runs the script. */
const hasPlayground = () => existsSync(join(stack, 'local', 'node_modules', 'graphiql'));
function playgroundPackages() {
  if (hasPlayground()) return;
  console.log('Installing the playground’s packages (once)…');
  const r = capture('npm', ['ci', '--no-audit', '--no-fund'], { cwd: join(stack, 'local') });
  if (r.status !== 0) console.warn('! The playground was not set up (npm ci in stack/local failed). The rest runs without it.');
}

function infra() {
  run('docker', ['compose', '-f', join(stack, 'infra', 'docker-compose.yml'), 'up', '-d', '--wait']);
  console.log('✓ npm registry on http://localhost:4873, image registry on localhost:5001');
}

/** The network's certificate, once certificates() has looked. */
let ca;

/** Fails in seconds what would otherwise fail after a long build. */
async function check() {
  if (process.env.GARAGE_SKIP_PREFLIGHT) return;
  console.log('Checking Docker, the network and the certificate…');
  const problems = await preflight(thisComputer(ca));
  if (problems.length > 0) {
    for (const p of problems) console.error(`✗ ${p}`);
    process.exit(1);
  }
  console.log('✓ ready to build');
}

async function build(only) {
  await check();
  const names = repoNames().filter((n) => only.length === 0 || only.includes(n));
  infra();
  // Packages first: every repo after the sdk installs from the registry.
  if (names.includes('platform-sdk')) {
    run('npx', ['-y', 'pnpm@12.26.0', 'install'], { cwd: join(workspace, 'platform-sdk') });
    run('npx', ['-y', 'pnpm@12.26.0', 'run', 'release'], { cwd: join(workspace, 'platform-sdk') });
  }
  // A pin the sdk no longer publishes would install only on the computer that made it: say so before building.
  const stale = checkVersions(workspace);
  if (stale.length > 0) {
    for (const p of stale) console.error(`✗ ${p}`);
    console.error('Fix with: node scripts/check-versions.mjs --write, then install in each repo named.');
    process.exit(1);
  }
  // The platform packages were built here: point the lockfiles at them for the build, and put the files back.
  const restore = await useLocalChecksums(workspace, names.filter((n) => n !== 'platform-sdk'), fromRegistry('http://localhost:4873'));
  process.on('exit', restore);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(130));
  for (const name of names) {
    if (name === 'platform-sdk') continue;
    const manifest = JSON.parse(readFileSync(join(workspace, name, 'package.json'), 'utf8'));
    if (!manifest.scripts?.image) continue;
    console.log(`\n== image: ${name}`);
    run('npm', ['run', 'image'], { cwd: join(workspace, name) });
  }
  restore();
}

/** Installs (npm or pnpm) in a repo that installs the platform packages, with this computer's checksums for them. */
async function install(name) {
  // The platform's own packages are not installed from the registry, so platform-sdk needs no help with its lockfile.
  const lockOf = (n) => n !== 'platform-sdk' && ['package-lock.json', 'pnpm-lock.yaml'].find((lock) => existsSync(join(workspace, n, lock)));
  if (!name || !lockOf(name)) {
    console.error(`Say which repo: ${repoNames().filter(lockOf).join(', ')}`);
    process.exit(1);
  }
  const restore = await useLocalChecksums(workspace, [name], fromRegistry('http://localhost:4873'));
  process.on('exit', restore);
  if (lockOf(name) === 'pnpm-lock.yaml') run('npx', ['-y', 'pnpm@12.26.0', 'install', '--frozen-lockfile'], { cwd: join(workspace, name) });
  else run('npm', ['install'], { cwd: join(workspace, name) });
  restore();
}

/** After changing one repo: build its images again and replace only its containers. */
async function refresh(name) {
  if (!name || !repoNames().includes(name) || !existsSync(deployFile(name))) {
    console.error(`Say which repo runs here: ${repoNames().filter((n) => existsSync(deployFile(n))).join(', ')}`);
    process.exit(1);
  }
  await build([name]);
  const services = servicesOf(deployFile(name));
  compose('up', '-d', '--no-deps', ...services);
  console.log(`✓ ${name} replaced: ${services.join(', ')}`);
}

async function up() {
  playgroundPackages();
  infra();
  compose('up', '-d', '--remove-orphans');
  await ready();
}

/**
 * The stack with live changes. The services run from their source and restart when it changes; with
 * withDebugger each also listens for a debugger, on its own port plus 4000 (the gateway's 5400 → 9400).
 * Stays in the foreground and shows what it copies in; Ctrl+C stops the watching and leaves the stack running.
 */
async function dev(withDebugger, only, showLogs = false) {
  const liveable = repoNames().filter((n) => existsSync(devFile(n)));
  const unknown = only.filter((n) => !liveable.includes(n));
  if (unknown.length) {
    console.error(`No live changes for ${unknown.join(', ')}. These repos have them: ${liveable.join(', ')}`);
    process.exit(1);
  }
  // Only the repos named run from source; the others run their built images, which need less memory.
  live = new Set(only.length ? only : liveable);
  console.log(`Live changes in: ${[...live].join(', ')}`);
  process.env.GARAGE_INSPECT = withDebugger ? '--inspect=0.0.0.0:9229' : '';
  process.env.GARAGE_JAVA_DEBUG = withDebugger ? '-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=*:5005' : '';
  process.env.GARAGE_SPRING_LOG = withDebugger ? 'DEBUG' : 'INFO';
  playgroundPackages();
  infra();
  compose('up', '-d', '--remove-orphans');
  await ready();
  const ports = debuggerPorts().filter((p) => live.has(p.repo));
  if (withDebugger && ports.length) {
    console.log('\nDebuggers (attach to localhost on the port; Node: chrome://inspect or VS Code "Attach", Java: "Remote JVM Debug"):');
    for (const { service, port, java } of ports) console.log(`  ${service.padEnd(16)} ${port}${java ? '   (Java)' : ''}`);
  }
  if (process.env.GARAGE_DEBUG) console.log(`\nThe calls between services (${process.env.GARAGE_DEBUG}) are printed by the service that makes them (web, studio, the subgraphs): node scripts/stack.mjs logs -f web`);
  console.log('\nWatching for changes. Ctrl+C stops watching; the stack keeps running (node scripts/stack.mjs up puts the built images back).\n');
  if (showLogs) {
    // The logs of the repos being watched, beside what watching copies in. Only services that exist: the staging and production ones do not unless asked for.
    const existing = new Set(capture('docker', composeArgs('ps', '--services', '--all')).stdout.split('\n').map((l) => l.trim()).filter(Boolean));
    const services = [...live].flatMap((n) => servicesOf(deployFile(n))).filter((s) => existing.has(s));
    const follower = spawn('docker', composeArgs('logs', '--follow', '--tail', '0', ...services), { stdio: 'inherit', shell: shellFor('docker') });
    process.on('exit', () => follower.kill());
    console.log(`Logs of ${services.join(', ')} follow. Ctrl+C stops the logs and the watching.\n`);
  }
  compose('watch', '--no-up');
}

/** The debugger ports the repos' compose.dev.yml files publish: 127.0.0.1:<port>:9229 (Node) or :5005 (Java). */
function debuggerPorts() {
  const found = [];
  for (const name of repoNames().filter((n) => existsSync(devFile(n)))) {
    let service = '';
    for (const line of readFileSync(devFile(name), 'utf8').split('\n')) {
      const s = /^ {2}([a-z][a-z0-9-]*):\s*$/.exec(line);
      if (s) service = s[1];
      const p = /127\.0\.0\.1:(\d+):(9229|5005)/.exec(line);
      if (p && service) found.push({ repo: name, service, port: Number(p[1]), java: p[2] === '5005' });
    }
  }
  return found.sort((a, b) => a.port - b.port);
}

/** Waits until every service is healthy and every one-off job (seed, publish) has finished well. */
async function ready(timeoutMs = 6 * 60_000) {
  const until = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < until) {
    const r = capture('docker', ['ps', '-a', '--filter', `label=com.docker.compose.project=${project}`, '--format', '{{.Names}}|{{.Status}}']);
    const rows = r.stdout.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => line.split('|'));
    const waiting = rows.filter(([, status]) => !(/\(healthy\)/.test(status) || /^Exited \(0\)/.test(status) || (/^Up/.test(status) && !/health/.test(status))));
    const failed = rows.filter(([, status]) => /^Exited \([1-9]/.test(status));
    if (failed.length) {
      console.error(`✗ ${failed.map(([n]) => n).join(', ')} stopped with an error. Try: node scripts/stack.mjs logs ${failed[0][0].replace(/^garage-|-1$/g, '')}`);
      process.exit(1);
    }
    if (rows.length > 0 && waiting.length === 0) return console.log(`✓ ${rows.length} containers are ready.\n  web http://127.0.0.1:5200   studio http://127.0.0.1:5300   phone app http://127.0.0.1:5250\n  traces http://127.0.0.1:16686   packages http://127.0.0.1:4873${hasPlayground() ? '   playground http://127.0.0.1:5460' : ''}`);
    const now = waiting.map(([n]) => n).join(', ');
    if (now !== last) console.log(`… waiting for ${now}`);
    last = now;
    await new Promise((r) => setTimeout(r, 3000));
  }
  console.error(`✗ Not ready after ${timeoutMs / 60_000} minutes: ${last}`);
  process.exit(1);
}

/** The names under `services:` in a compose file. */
function servicesOf(file) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const start = lines.findIndex((l) => /^services:\s*$/.test(l));
  const names = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line) && !/^\s*#/.test(line)) break;
    const m = /^ {2}([a-z][a-z0-9-]*):\s*$/.exec(line);
    if (m) names.push(m[1]);
  }
  return names;
}

/** Puts the network's certificate, if there is one, where the builds and the npm registry look for it. */
function certificates() {
  let found;
  try {
    found = extraCa({ outDir: join(stack, '.generated') });
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exit(1);
  }
  process.env.GARAGE_CA_FILE = (found?.file ?? join(stack, 'infra', 'no-extra-ca')).replace(/\\/g, '/');
  process.env.GARAGE_CA_IN_REGISTRY = found ? '/certs/extra-ca.pem' : '';
  ca = found;
  if (!found) return;
  process.env.NODE_EXTRA_CA_CERTS = found.file;
  console.log(`✓ giving the builds ${found.count} certificate${found.count === 1 ? '' : 's'} from ${found.from}`);
}

const [command, ...args] = process.argv.slice(2);
// --debug or --debug=graphql,http: what to print about the calls services make to each other. `debug` turns it on.
const debugFlag = args.find((a) => a === '--debug' || a.startsWith('--debug='));
const rest = args.filter((a) => a !== debugFlag && a !== '--envs' && a !== '--logs');
if (args.includes('--envs') || ['down', 'reset', 'status', 'logs'].includes(command ?? '')) process.env.GARAGE_ENVS = '1';
if (debugFlag || command === 'debug') process.env.GARAGE_DEBUG = debugFlag?.includes('=') ? debugFlag.split('=')[1] : 'graphql';
if (['check', 'infra', 'build', 'up', 'dev', 'debug', 'refresh', 'install'].includes(command ?? '')) certificates();
switch (command) {
  case 'check':
    await check();
    break;
  case 'infra':
    infra();
    break;
  case 'build':
    await build(rest);
    break;
  case 'up':
    await up();
    break;
  case 'dev':
    await dev(false, rest, args.includes('--logs'));
    break;
  case 'debug':
    await dev(true, rest, args.includes('--logs'));
    break;
  case 'refresh':
    await refresh(rest[0]);
    break;
  case 'install':
    await install(rest[0]);
    break;
  case 'down':
    compose('down', '--remove-orphans');
    break;
  case 'reset':
    compose('down', '--remove-orphans', '--volumes');
    break;
  case 'status':
    compose('ps', '-a');
    break;
  case 'logs':
    // logs -f <service> follows; logs <service> shows the last lines.
    compose('logs', '--tail', '80', ...rest);
    break;
  case 'repos':
    for (const name of repoNames()) console.log(`${name.padEnd(18)} ${existsSync(deployFile(name)) ? 'runs: ' + servicesOf(deployFile(name)).join(', ') : '(packages or tooling only)'}`);
    break;
  default:
    // The usage: the comment at the top of this file, from its first line to the second empty one.
    const lines = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1);
    const end = lines.findIndex((l, i) => i > 1 && l.trim() === '//');
    console.log(lines.slice(0, end).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
    process.exit(command ? 1 : 0);
}
