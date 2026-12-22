#!/usr/bin/env node
// Runs the whole product on this computer without Docker: Node (nvm), a JDK 21 and Maven (sdkman), nothing that
// needs administrator rights. The Docker commands (scripts/stack.mjs) are separate and unchanged.
//
//   node local/run.mjs check    the tools, the download addresses
//   node local/run.mjs build    install and build every folder
//   node local/run.mjs up       start everything, and stay; Ctrl+C stops it all
//   node local/run.mjs reset    delete the data kept by up (screens, schema, flags)
//
// GARAGE_LOCAL_SKIP=vehicles starts everything but the named services, and waits for them to answer: for a service
// you run yourself, such as one that cannot start on this computer.
//
// Differences from Docker: the router is Apollo's Node gateway (local/router.mjs), upkeep and vehicles keep their
// data in memory, the registries keep theirs in files, and there is no trace viewer.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, openSync, closeSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extraCa } from '../scripts/certs.mjs';
import { check as checkVersions } from '../scripts/check-versions.mjs';
import { fromRegistry, useLocalChecksums } from '../scripts/lock-checksums.mjs';
import { studioRepo } from '../scripts/studio-repos.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const stack = resolve(here, '..');
const workspace = resolve(stack, '..');
const state = join(stack, '.generated', 'local');
const data = join(state, 'data');
const logs = join(state, 'logs');
const REGISTRY = 'http://localhost:4873/';
const windows = process.platform === 'win32';
const PNPM = ['-y', 'pnpm@12.26.0'];

const say = (text) => console.log(text);
const fail = (text) => {
  console.error(`✗ ${text}`);
  process.exit(1);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// npm, npx and mvn are scripts on Windows, which only a shell starts; a shell needs a path with spaces quoted.
const needsShell = (command) => windows && ['npm', 'npx', 'mvn'].includes(command);

function run(command, args, cwd) {
  const r = spawnSync(command, args, { cwd, stdio: 'inherit', shell: needsShell(command) });
  if (r.status !== 0) fail(`${command} ${args.join(' ')} failed in ${cwd}`);
}
const output = (command, args) => {
  const r = spawnSync(command, args, { encoding: 'utf8', shell: needsShell(command) });
  return r.error || r.status !== 0 ? undefined : `${r.stdout}${r.stderr}`;
};

/** A network that inspects HTTPS: Node, npm and Java are each told about its certificate. */
function certificates() {
  const found = extraCa({ outDir: join(stack, '.generated') });
  if (!found) return;
  process.env.NODE_EXTRA_CA_CERTS = found.file;
  const home = /java\.home = (.*)/.exec(output('java', ['-XshowSettings:properties', '-version']) ?? '')?.[1]?.trim();
  if (!home) return say('! Java was not asked to trust the extra certificate: java.home was not found.');
  mkdirSync(state, { recursive: true });
  const store = join(state, 'cacerts');
  rmSync(store, { force: true });
  copyFileSync(join(home, 'lib', 'security', 'cacerts'), store);
  const blocks = readFileSync(found.file, 'utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [];
  let added = 0;
  for (const [i, block] of blocks.entries()) {
    const file = join(state, 'one.pem');
    writeFileSync(file, `${block}\n`);
    if (spawnSync(join(home, 'bin', 'keytool'), ['-importcert', '-noprompt', '-keystore', store, '-storepass', 'changeit', '-alias', `garage-${i}`, '-file', file]).status === 0) added += 1;
  }
  const trust = `-Djavax.net.ssl.trustStore=${store.replace(/\\/g, '/')} -Djavax.net.ssl.trustStorePassword=changeit`;
  process.env.JAVA_TOOL_OPTIONS = `${process.env.JAVA_TOOL_OPTIONS ?? ''} ${trust}`.trim();
  say(`✓ giving Node and Java ${added} certificates from ${found.from}`);
}

async function check() {
  const problems = [];
  if (Number(process.versions.node.split('.')[0]) < 24) problems.push(`Node 24 or newer is needed; this is ${process.version}. Run: nvm install 24 && nvm use 24`);
  const java = /version "(\d+)/.exec(output('java', ['-version']) ?? '')?.[1];
  if (Number(java) < 21) problems.push(`A JDK 21 or newer is needed${java ? `; this is ${java}` : ''}. Run: sdk list java, then sdk install java <a 21 one ending in -tem>`);
  if (!output('mvn', ['-v'])) problems.push('Maven was not found. Run: sdk install maven');
  if (!output('git', ['--version'])) problems.push('git was not found.');
  certificates();
  for (const address of ['https://registry.npmjs.org/', 'https://repo.maven.apache.org/maven2/']) {
    // Node reads the extra certificate only as it starts, so the address is asked for from a new one.
    const r = spawnSync(process.execPath, ['-e', `fetch(${JSON.stringify(address)}, { signal: AbortSignal.timeout(15000) }).then(() => process.exit(0), (e) => { console.log(e.cause?.code ?? e.message); process.exit(1); })`], { encoding: 'utf8' });
    if (r.status !== 0) problems.push(`${address} could not be reached from here (${r.stdout.trim()}). If your network inspects HTTPS, export its certificate and set NODE_EXTRA_CA_CERTS; if it uses its own Maven mirror, set it in ~/.m2/settings.xml.`);
  }
  if (problems.length > 0) {
    for (const p of problems) console.error(`✗ ${p}`);
    process.exit(1);
  }
  say('✓ ready to build without Docker');
}

const answers = async (url) => {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
};

/** The local npm registry for the platform's own packages, started here unless one is already on its port. */
async function npmRegistry() {
  if (await answers(`${REGISTRY}-/ping`)) return () => {};
  mkdirSync(join(state, 'npm-registry'), { recursive: true });
  const config = join(state, 'verdaccio.yaml');
  writeFileSync(config, readFileSync(join(stack, 'infra', 'verdaccio.yaml'), 'utf8').replaceAll('/verdaccio/storage', join(state, 'npm-registry').replace(/\\/g, '/')));
  const child = start('npx', ['-y', 'verdaccio@6', '--config', config, '--listen', '127.0.0.1:4873'], { cwd: state, log: 'npm-registry' });
  for (let i = 0; i < 120; i += 1) {
    if (await answers(`${REGISTRY}-/ping`)) return () => kill(child);
    await sleep(1000);
  }
  kill(child);
  return fail(`The local npm registry did not start. See ${join(logs, 'npm-registry.log')}`);
}

async function build() {
  await check();
  const registry = await npmRegistry();
  process.on('exit', registry);
  // Ctrl+C or a closed terminal: the lock files are put back and the registry stopped, as when the build ends.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(130));
  // The router and the reader of the compose files.
  run('npm', ['ci', '--no-audit', '--no-fund'], here);
  const { repoNames: names } = await import('./services.mjs');
  const repos = names(workspace);

  say('\n== platform-sdk');
  run('npx', [...PNPM, 'install'], join(workspace, 'platform-sdk'));
  run('npx', [...PNPM, 'run', 'release'], join(workspace, 'platform-sdk'));
  const stale = checkVersions(workspace);
  if (stale.length > 0) fail(`${stale.join('\n✗ ')}\nFix with: node scripts/check-versions.mjs --write, then install in each repo named.`);

  const restore = await useLocalChecksums(workspace, repos.filter((n) => n !== 'platform-sdk'), fromRegistry(REGISTRY.slice(0, -1)));
  process.on('exit', restore);
  for (const name of repos.filter((n) => n !== 'platform-sdk')) {
    const dir = join(workspace, name);
    if (!existsSync(join(dir, 'package.json'))) continue;
    say(`\n== ${name}`);
    if (existsSync(join(dir, 'pnpm-lock.yaml'))) {
      run('npx', [...PNPM, 'install', '--frozen-lockfile', '--registry', REGISTRY], dir);
      run('npx', [...PNPM, '-r', 'run', 'build'], dir);
      continue;
    }
    run('npm', [existsSync(join(dir, 'package-lock.json')) ? 'ci' : 'install', '--no-audit', '--no-fund', `--registry=${REGISTRY}`, '--replace-registry-host=always'], dir);
    if (name === 'web') run('npm', ['run', 'build'], dir);
    if (name === 'mobile') {
      process.env.EXPO_PUBLIC_GATEWAY_URL = 'http://127.0.0.1:5400/graphql';
      process.env.EXPO_PUBLIC_IDENTITY_URL = 'http://127.0.0.1:5430';
      run(process.execPath, ['scripts/export-web.mjs', 'dist-web'], dir);
    }
    if (name.startsWith('domain-') && existsSync(join(dir, 'tsconfig.json'))) run('npx', ['tsc', '-p', 'tsconfig.json'], dir);
    if (existsSync(join(dir, 'pom.xml'))) run('mvn', ['-B', '-q', '-DskipTests', 'package'], dir);
  }
  restore();
  registry();
  say('\n✓ built. Start it with: node local/run.mjs up');
}

const children = new Set();
function start(command, args, { cwd, env = {}, log }) {
  mkdirSync(logs, { recursive: true });
  const file = join(logs, `${log}.log`);
  const out = openSync(file, 'a');
  // Its own process group (not on Windows), so whatever it starts is stopped with it.
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', out, out], shell: needsShell(command), detached: !windows });
  closeSync(out);
  children.add(child);
  child.on('exit', () => children.delete(child));
  child.on('error', (error) => appendFileSync(file, `could not start ${command}: ${error.message}\n`));
  return child;
}
function kill(child) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  try {
    if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
    else process.kill(-child.pid, 'SIGTERM');
  } catch {
    // It ended in the meantime.
  }
}
const stopAll = () => { for (const child of children) kill(child); };

const tail = (name, lines = 15) => readFileSync(join(logs, `${name}.log`), 'utf8').trimEnd().split('\n').slice(-lines).join('\n');
const inUse = (port) => new Promise((done) => {
  const socket = connect({ port, host: '127.0.0.1' });
  socket.on('connect', () => { socket.destroy(); done(true); });
  socket.on('error', () => done(false));
});

async function up() {
  if (!existsSync(join(here, 'node_modules')) || !existsSync(join(workspace, 'web', '.next'))) fail('Not built yet. Run: node local/run.mjs build');
  certificates();
  const { localServices, repoNames } = await import('./services.mjs');
  mkdirSync(data, { recursive: true });
  rmSync(logs, { recursive: true, force: true });
  const services = localServices({ workspace, data });
  const left = new Set((process.env.GARAGE_LOCAL_SKIP ?? '').split(',').filter(Boolean));

  const ports = [...services.filter((s) => !left.has(s.name)).flatMap((s) => (s.health ? [Number(new URL(s.health).port)] : [])), 4000, 5460];
  const taken = [];
  for (const port of ports) if (await inUse(port)) taken.push(port);
  if (taken.length > 0) fail(`Port ${taken.join(', ')} already in use. Is the Docker stack running (node scripts/stack.mjs down), or an earlier run?`);

  // A copy of each team folder, for the Studio to commit on a branch in (as under Docker).
  const clones = join(stack, '.generated', 'repos');
  mkdirSync(clones, { recursive: true });
  for (const name of repoNames(workspace).filter((n) => n.startsWith('domain-') && !existsSync(join(clones, n, '.git')))) studioRepo(join(workspace, name), join(clones, name));

  process.on('exit', stopAll);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(0));
  let stopping = false;
  const broken = (service, what) => {
    if (stopping) return;
    stopping = true;
    console.error(`✗ ${service.name} ${what}. The last lines of ${join(logs, `${service.name}.log`)}:\n${tail(service.name)}`);
    process.exit(1);
  };

  const ready = new Map();
  const begin = async (service) => {
    await Promise.all(service.after.map((name) => ready.get(name)));
    if (left.has(service.name)) {
      say(`… waiting for ${service.name}, which you run yourself`);
      for (let i = 0; i < 600 && !(await answers(service.health)); i += 1) await sleep(1000);
      return say(`✓ ${service.name} (yours)`);
    }
    const command = service.command === 'node' ? process.execPath : service.command;
    const options = { cwd: service.cwd, env: service.env, log: service.name };
    if (service.once) {
      for (let attempt = 1; ; attempt += 1) {
        const code = await new Promise((done) => start(command, service.args, options).on('exit', done));
        if (code === 0) return say(`✓ ${service.name} done`);
        if (attempt >= 40) broken(service, 'did not finish');
        await sleep(4000);
      }
    }
    const child = start(command, service.args, options);
    child.on('exit', (code) => broken(service, `stopped (${code})`));
    for (let i = 0; i < 180; i += 1) {
      if (!service.health || (await answers(service.health))) return say(`✓ ${service.name}`);
      await sleep(1000);
    }
    return broken(service, 'did not become ready in three minutes');
  };
  // Every entry is put in the map before any of them looks for what it waits for.
  let release;
  const all = new Promise((r) => { release = r; });
  for (const service of services) ready.set(service.name, all.then(() => begin(service)));
  release();
  await Promise.all(ready.values());
  // The page for reading the schema and trying queries.
  start(process.execPath, [join(here, 'playground.mjs')], { cwd: here, log: 'playground' });
  say(`\n✓ everything is running, without Docker.\n  web http://127.0.0.1:5200   studio http://127.0.0.1:5300   phone app http://127.0.0.1:5250\n  GraphQL playground http://127.0.0.1:5460\n  logs in ${logs}\n\nCtrl+C stops it all.`);
  setInterval(() => {}, 60_000);
}

const command = process.argv[2];
if (command === 'check') await check();
else if (command === 'build') await build();
else if (command === 'up') await up();
else if (command === 'reset') {
  rmSync(data, { recursive: true, force: true });
  rmSync(join(stack, '.generated', 'repos'), { recursive: true, force: true });
  say('✓ the data kept without Docker is deleted');
} else {
  console.error('Use: node local/run.mjs check | build | up | reset');
  process.exit(1);
}
