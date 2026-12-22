#!/usr/bin/env node
// Makes a new domain repo next to the others:
//   npm create garage-domain <name> [--spring] [--dir <folder>] [--graph-port <port>] [--service-port <port>]
//
// It starts with one module, one screen, a subgraph and a backend that answer at once, the Docker image,
// the deploy file the stack picks up by itself, the tests and the CI file. --spring makes the backend a
// Java (Spring Boot) service that is itself the subgraph; without it, a Node subgraph in front of a Node service.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
// Options that take a value; the value is not the repo's name.
const withValue = new Set(['--dir', '--graph-port', '--service-port']);
const name = args.find((a, i) => !a.startsWith('--') && !withValue.has(args[i - 1]));
const flag = (n) => args.includes(`--${n}`);
const option = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);

if (!name || !/^[a-z][a-z0-9]*$/.test(name)) {
  console.error('Give the new repo a short lowercase name, such as: npm create garage-domain fuel');
  process.exit(1);
}

const flavour = flag('spring') ? 'spring' : 'node';
const parent = resolve(option('dir', process.cwd()));
const target = join(parent, `domain-${name}`);
if (existsSync(target)) {
  console.error(`${target} already exists.`);
  process.exit(1);
}

/** Ports already taken by the domain repos next to this one, so a new one takes the next free pair. */
function usedPorts(folder) {
  const taken = new Set();
  if (!existsSync(folder)) return taken;
  for (const d of readdirSync(folder)) {
    const file = join(folder, d, 'deploy', 'compose.yml');
    if (existsSync(file)) for (const m of readFileSync(file, 'utf8').matchAll(/127\.0\.0\.1:(\d+):/g)) taken.add(Number(m[1]));
  }
  return taken;
}
const taken = usedPorts(parent);
let graphPort = Number(option('graph-port', 0));
if (!graphPort) for (graphPort = 5700; taken.has(graphPort) || taken.has(graphPort + 10); graphPort += 20);
const servicePort = Number(option('service-port', graphPort + 10));

const Name = name[0].toUpperCase() + name.slice(1);
// Under the stack's debug command a service's debugger is on its own port plus 4000.
const replace = (text) => text
  .replaceAll('__SERVICE_DEBUG_PORT__', String(servicePort + 4000))
  .replaceAll('__GRAPH_DEBUG_PORT__', String(graphPort + 4000))
  .replaceAll('__SERVICE_PORT__', String(servicePort))
  .replaceAll('__GRAPH_PORT__', String(graphPort))
  .replaceAll('__NAME__', name.toUpperCase())
  .replaceAll('__Name__', Name)
  .replaceAll('__name__', name);
const renamed = { gitignore: '.gitignore', npmrc: '.npmrc', dockerignore: '.dockerignore' };

function copy(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    const source = join(from, entry);
    const destination = join(to, replace(renamed[entry] ?? entry));
    if (statSync(source).isDirectory()) copy(source, destination);
    else {
      mkdirSync(dirname(destination), { recursive: true });
      const bytes = readFileSync(source);
      // Text files get the name filled in; anything else (a jar, an image) is copied as it is.
      writeFileSync(destination, /\.(jar|png|jpg|ico|gz|tgz)$/.test(entry) ? bytes : replace(bytes.toString('utf8')));
    }
  }
}

const templates = join(here, '..', 'templates', flavour);
copy(templates, target);
spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: target });

console.log(`✓ Made ${target} (${flavour === 'spring' ? 'Java, Spring Boot' : 'Node'}, ${flavour === 'spring' ? `port ${graphPort}` : `ports ${graphPort} and ${servicePort}`})

Next:
  cd domain-${name}
  npm install${flavour === 'spring' ? '' : '\n  npm run check\n  npm test'}
  ${flavour === 'spring' ? 'npm run check && npm test       # needs Java 21 and Maven, or just: npm run image' : ''}
  npm run image                   # builds and pushes the image
Then, from the stack repo: node scripts/stack.mjs up   (nothing else changes: the stack finds deploy/compose.yml here)`);
