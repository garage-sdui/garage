// What to start when the product runs without Docker, read from the compose files Docker uses, so a setting is
// written once. Only what differs outside Docker is said here: addresses, folders, where data is kept.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';

const here = dirname(fileURLToPath(import.meta.url));
const loopback = pathToFileURL(join(here, 'loopback.mjs')).href;

export const repoNames = (workspace) => [
  ...['platform-sdk', 'graph', 'screens', 'web', 'mobile'],
  ...readdirSync(workspace).filter((d) => d.startsWith('domain-') && existsSync(join(workspace, d, 'package.json'))).sort(),
].filter((name) => existsSync(join(workspace, name)));

/** ${NAME} and ${NAME:-default}, as compose reads them; $$ is a dollar. */
const fill = (value, env) => String(value).replace(/\$\$|\$\{([A-Z0-9_]+)(?::-([^}]*))?\}/g, (all, name, fallback) => (all === '$$' ? '$' : env[name] || fallback || ''));

/** What each kind of person may do in a team's own area (deploy/permissions.json), as the stack tells the sign-in stand-in. */
function permissions(workspace) {
  const merged = {};
  for (const name of repoNames(workspace)) {
    const file = join(workspace, name, 'deploy', 'permissions.json');
    if (!existsSync(file)) continue;
    for (const [role, list] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) merged[role] = [...new Set([...(merged[role] ?? []), ...list])];
  }
  return JSON.stringify(merged);
}

/** Services that can keep their data in memory when there is no DynamoDB, and the setting that says so. */
const MEMORY = { 'upkeep-service': 'UPKEEP_STORE', 'fuel-service': 'FUEL_STORE' };

const skipped = (name, service) => /^(amazon\/|jaegertracing\/)/.test(service.image ?? '') || service.profiles?.length || (name === 'dynamodb');

export function localServices({ workspace, data, env = process.env }) {
  const found = [];
  for (const repo of repoNames(workspace)) {
    const file = join(workspace, repo, 'deploy', 'compose.yml');
    if (!existsSync(file)) continue;
    const compose = parse(readFileSync(file, 'utf8'), { merge: true });
    for (const [name, service] of Object.entries(compose.services ?? {})) if (!skipped(name, service)) found.push({ repo, name, service });
  }
  const names = new Set(found.map((s) => s.name));
  const address = (value) => value.replace(/\/\/([a-z][a-z0-9-]*):(\d+)/g, (all, host, port) => (names.has(host) ? `//127.0.0.1:${port}` : all));

  return found.map(({ repo, name, service }) => {
    const dir = join(workspace, repo);
    const set = {};
    for (const [key, value] of Object.entries(service.environment ?? {})) set[key] = address(fill(value, env)).replace(/^\/data\//, `${data}/`).replace(/^\/repos$/, join(here, '..', '.generated', 'repos'));
    for (const key of ['SUPERGRAPH_FILE', 'FLAGS_FILE']) if (set[key]) set[key] = join(data, set[key].slice(data.length + 1));
    if (name === 'identity') set.GARAGE_EXTRA_PERMISSIONS = permissions(workspace);
    if (set.DYNAMODB_TABLE) set.REGISTRY_FILE = join(data, `${set.DYNAMODB_TABLE}.json`);
    if (set.DYNAMO_ENDPOINT && MEMORY[name]) set[MEMORY[name]] = 'memory';
    const spring = existsSync(join(dir, 'pom.xml')) && !service.command;
    if (set.DYNAMO_ENDPOINT && !spring && !MEMORY[name]) throw new Error(`${name} keeps its data in DynamoDB and has no store to use without one.`);
    for (const key of ['DYNAMODB_TABLE', 'DYNAMODB_ENDPOINT', 'DYNAMO_ENDPOINT', 'OTEL_EXPORTER_OTLP_ENDPOINT']) delete set[key];

    const publish = String(service.command ?? '').includes('garage publish');
    const once = publish || service.restart === 'no';
    const cwd = service.working_dir ? join(dir, service.working_dir.replace(/^\/repo\/?/, '')) : dir;
    let command = 'node';
    let args;
    if (publish) {
      command = 'npx';
      args = ['garage', 'publish'];
    } else if (name === 'router') {
      // Apollo Router is a program of its own; here the router in Node stands in for it.
      args = [join(here, 'router.mjs')];
      set.ROUTER_SUPERGRAPH_FILE = join(data, 'supergraph.graphql');
      for (const key of Object.keys(set)) if (/^(APOLLO|ROUTER_TRACES)_/.test(key)) delete set[key];
    } else if (service.command) {
      const [first, ...rest] = Array.isArray(service.command) ? service.command : service.command.split(/\s+/);
      if (first !== 'node') throw new Error(`${name}: only Node commands can be started without Docker (${service.command}).`);
      args = rest.map((a) => (a.startsWith('/repo/') ? join(dir, a.slice('/repo/'.length)) : a));
    } else if (spring) {
      command = 'java';
      const artifact = /<artifactId>([^<]+)<\/artifactId>\s*<version>([^<]+)<\/version>/.exec(readFileSync(join(dir, 'pom.xml'), 'utf8').replace(/<parent>[\s\S]*?<\/parent>/, ''));
      args = ['-XX:+UseSerialGC', '-Xmx256m', '-jar', join(dir, 'target', `${artifact[1]}-${artifact[2]}.jar`)];
      Object.assign(set, { SPRING_PROFILES_ACTIVE: 'memory', SERVER_ADDRESS: '127.0.0.1', MANAGEMENT_TRACING_SAMPLING_PROBABILITY: '0' });
    } else if (name === 'web') {
      args = [join('node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(service.ports?.[0] ?? '5200').split(':').at(-1)];
    } else if (name === 'mobile-web') {
      args = [join('scripts', 'serve.mjs'), 'dist-web'];
    } else throw new Error(`${name}: it has no command in ${repo}/deploy/compose.yml; say in stack/local/services.mjs how to start it.`);
    if (command !== 'java') set.NODE_OPTIONS = `--import ${loopback}`;

    const health = name === 'router' ? 'http://127.0.0.1:8088/health' : /http:\/\/127\.0\.0\.1:\d+\/[^\s"']*/.exec(String(service.healthcheck?.test ?? ''))?.[0];
    const after = Object.keys(service.depends_on ?? {}).filter((d) => names.has(d));
    return { name, repo, command, args, cwd, env: set, health, after, once };
  });
}
