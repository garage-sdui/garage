// Running without Docker takes its list of services and their settings from the same compose files Docker uses.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { localServices } from './services.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const workspace = resolve(here, '..', '..');
const data = join(here, '..', '.generated', 'local', 'data');
const services = localServices({ workspace, data, env: {} });
const by = (name) => services.find((s) => s.name === name);

describe('what runs without Docker', () => {
  it('is every service of the compose files, but the databases, the trace viewer and the other environments', () => {
    assert.deepEqual(services.map((s) => s.name).sort(), [
      'flags', 'fuel-graph', 'fuel-publish', 'fuel-service', 'gateway', 'identity', 'mobile-web', 'parts-graph', 'parts-publish', 'parts-service', 'router', 'screens', 'seed', 'studio', 'subgraphs',
      'upkeep-graph', 'upkeep-publish', 'upkeep-service', 'vehicles', 'vehicles-publish', 'web',
    ]);
  });

  it('runs once what Docker runs once', () => {
    assert.deepEqual(services.filter((s) => s.once).map((s) => s.name).sort(), ['fuel-publish', 'parts-publish', 'seed', 'upkeep-publish', 'vehicles-publish']);
  });

  it('keeps no name or path that only exists inside Docker', () => {
    for (const service of services) {
      for (const [key, value] of Object.entries(service.env)) {
        assert.doesNotMatch(value, /\/\/(identity|screens|subgraphs|gateway|router|flags|jaeger|dynamodb|vehicles|[a-z]+-(graph|service|db))[:/]/, `${service.name} ${key}`);
        assert.doesNotMatch(value, /(^|[= ])\/(data|repo|repos|graph)\//, `${service.name} ${key}`);
        assert.doesNotMatch(value, /\$\{/, `${service.name} ${key}`);
      }
      for (const arg of service.args) assert.doesNotMatch(arg, /^\/(repo|data|dist|graph)\//, `${service.name} ${arg}`);
    }
    assert.equal(by('web').env.GATEWAY_URL, 'http://127.0.0.1:5400/graphql');
    assert.equal(by('screens').env.GRAPH_URL, 'http://127.0.0.1:5405');
    assert.equal(by('upkeep-graph').env.UPKEEP_SERVICE_URL, 'http://127.0.0.1:5610');
  });

  it('keeps data in files where Docker has a database', () => {
    assert.equal(by('screens').env.DYNAMODB_TABLE, undefined);
    assert.equal(by('screens').env.REGISTRY_FILE, join(data, 'garage-registry.json'));
    assert.equal(by('subgraphs').env.REGISTRY_FILE, join(data, 'garage-graph.json'));
    assert.equal(by('gateway').env.SUPERGRAPH_FILE, join(data, 'supergraph.graphql'));
    assert.equal(by('router').env.ROUTER_SUPERGRAPH_FILE, join(data, 'supergraph.graphql'));
    assert.equal(by('upkeep-service').env.UPKEEP_STORE, 'memory');
    assert.equal(by('upkeep-service').env.DYNAMO_ENDPOINT, undefined);
    assert.equal(by('fuel-service').env.FUEL_STORE, 'memory');
    assert.equal(by('fuel-service').env.DYNAMO_ENDPOINT, undefined);
    assert.match(by('vehicles').env.SPRING_PROFILES_ACTIVE, /memory/);
    assert.equal(by('vehicles').env.DYNAMO_ENDPOINT, undefined);
  });

  it('sends no traces, as there is nothing to receive them', () => {
    for (const service of services) assert.equal(service.env.OTEL_EXPORTER_OTLP_ENDPOINT, undefined, service.name);
  });

  it('tells the sign-in service what each team’s people may do', () => {
    assert.match(by('identity').env.GARAGE_EXTRA_PERMISSIONS, /parts:read/);
  });

  it('waits for a service’s health before what needs it', () => {
    assert.equal(by('router').health, 'http://127.0.0.1:8088/health');
    assert.ok(by('router').after.includes('gateway'));
    assert.ok(by('web').after.includes('router'));
    assert.ok(by('screens').after.includes('subgraphs'));
    assert.ok(!by('screens').after.includes('dynamodb'));
  });

  it('lets nothing outside this computer in', () => {
    // The sign-in stand-in lets anyone be anyone, so no server may be reachable from the network.
    for (const service of services.filter((s) => s.command !== 'java')) assert.match(service.env.NODE_OPTIONS, /loopback\.mjs/, service.name);
    assert.equal(by('vehicles').env.SERVER_ADDRESS, '127.0.0.1');
    const asked = `import { createServer } from 'node:net'; const s = createServer(); s.listen(0, '0.0.0.0', () => { console.log(s.address().address); s.close(); });`;
    for (const code of [asked, asked.replace("0, '0.0.0.0', ", '0, '), asked.replace("0, '0.0.0.0', ", "{ port: 0, host: '::' }, ")]) {
      const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(here, 'loopback.mjs')).href, '--input-type=module', '-e', code], { encoding: 'utf8' });
      assert.equal(r.stdout.trim(), '127.0.0.1', r.stderr);
    }
  });
});
