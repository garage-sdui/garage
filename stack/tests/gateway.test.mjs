import { ALL_COMPONENTS } from './components.mjs';
import { readFile } from 'node:fs/promises';
// What the gateway must do, whatever joins the subgraphs behind it. Runs against the stack in Docker, after api.test.mjs.
// Some of these stop a container and start it again, and the last one uses up one person's requests for a minute.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, it } from 'node:test';

const GW = process.env.GATEWAY ?? 'http://127.0.0.1:5400/graphql';
const IDENTITY = process.env.IDENTITY ?? 'http://127.0.0.1:5430';
const SUBGRAPHS = process.env.SUBGRAPHS ?? 'http://127.0.0.1:5405';
const SCREENS = process.env.SCREENS ?? 'http://127.0.0.1:5410';
const ctx = { app: 'garage-web', platform: 'web', rendererVersion: '1.1.0', components: ALL_COMPONENTS };
const SCREEN = 'query($id: ID!, $params: JSON, $ctx: ClientContext!) { screen(id: $id, params: $params, ctx: $ctx) { id layout problems { path reason } } }';

const tokens = {};
const signIn = async (person) => (tokens[person] ??= (await (await fetch(`${IDENTITY}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person }) })).json()).token);
const gql = async (person, query, variables = {}, headers = {}) => {
  const r = await fetch(GW, { method: 'POST', headers: { 'content-type': 'application/json', ...(person && { authorization: `Bearer ${await signIn(person)}` }), ...headers }, body: JSON.stringify({ query, variables }) });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => ({})) };
};
const page = (person, id, params) => gql(person, SCREEN, { id, params, ctx });
/** A call to the registry as the vehicles team's own account, as its CI makes it. */
const asVehicles = async (method, path, body) => {
  const { token } = await (await fetch(`${IDENTITY}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'team-vehicles', secret: 'local-team-secret' }) })).json();
  return (await fetch(`${SCREENS}/registry${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, ...(body && { body: JSON.stringify(body) }) })).status;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const code = (r) => r.body.errors?.[0]?.extensions?.code;

// Never block while docker works: a blocked test cannot notice that a server closed an idle connection, and then reuses it.
const docker = async (...args) => (await promisify(execFile)('docker', args, { encoding: 'utf8' })).stdout.trim();
/** Runs a check with one container stopped, and always starts it again and waits until it is healthy. */
async function without(container, check) {
  await docker('stop', container);
  try {
    await check();
  } finally {
    await docker('start', container);
    for (let i = 0; i < 60 && (await docker('inspect', '-f', '{{.State.Health.Status}}', container)) !== 'healthy'; i += 1) await sleep(2000);
  }
}

describe('the gateway', () => {
  it('refuses a body over one megabyte', async () => {
    const r = await gql('dana', `{ __typename } # ${'x'.repeat(1_100_000)}`);
    assert.equal(r.status, 413);
  });

  it('refuses a query with too many renamed fields, or nested too deeply', async () => {
    const many = await gql('dana', `{ ${Array.from({ length: 25 }, (_, i) => `a${i}: __typename`).join(' ')} }`);
    assert.equal(code(many), 'QUERY_TOO_BIG');
    let deep = 'name';
    for (let i = 0; i < 7; i += 1) deep = `name vehicle { driver { ${deep} } }`;
    assert.equal(code(await gql('dana', `{ driver(id: "d1") { ${deep} } }`)), 'QUERY_TOO_BIG');
  });

  it('answers a query that is not GraphQL, or asks for what is not there, with an error and no data', async () => {
    const broken = await gql('dana', '{ vehicles(');
    assert.equal(broken.status, 200);
    assert.equal(code(broken), 'GRAPHQL_PARSE_FAILED');
    const unknown = await gql('dana', '{ nope }');
    assert.equal(unknown.status, 200);
    assert.equal(code(unknown), 'GRAPHQL_VALIDATION_FAILED');
  });

  it('lets the phone app in a browser ask from its own address', async () => {
    const origin = 'http://127.0.0.1:5250';
    const before = await fetch(GW, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST' } });
    assert.equal(before.headers.get('access-control-allow-origin'), origin);
    const after = await gql('dana', '{ __typename }', {}, { origin });
    assert.equal(after.headers.get('access-control-allow-origin'), origin);
    const other = await gql('dana', '{ __typename }', {}, { origin: 'http://elsewhere.example' });
    assert.equal(other.headers.get('access-control-allow-origin'), null);
  });

  it('does not let a screen query load another screen', async () => {
    const r = await gql('dana', 'query($c: ClientContext!) { screen(id: "vehicles.list", ctx: $c) { id } }', { c: ctx }, { 'x-garage-inner': 'screen-service' });
    assert.equal(code(r), 'FORBIDDEN');
  });

  it("ignores a caller's own header for a team token", async () => {
    const r = await gql('dana', '{ vehicles(first: 1) { rows { id } } }', {}, { 'x-garage-token-vehicles': 'made-up', 'x-garage-token-upkeep': 'made-up' });
    assert.equal(r.body.errors, undefined);
    assert.equal(r.body.data.vehicles.rows.length, 1);
  });

  it('never gives one person the answer to another who asked the same thing at the same moment', async () => {
    const ask = (person) => gql(person, '{ myVehicle { id } me { sub } }');
    const answers = await Promise.all(Array.from({ length: 12 }, (_, i) => ask(i % 2 ? 'lee' : 'dana')));
    answers.forEach((r, i) => {
      assert.equal(r.body.data.me.sub, i % 2 ? 'lee' : 'dana');
      assert.equal(r.body.data.myVehicle?.id ?? null, i % 2 ? 'v1' : null);
    });
  });

  it('keeps the page when the second team is down, and names the parts that are missing', async () => {
    const space = 'demo-essential-data';
    const file = JSON.parse(await readFile(new URL('../../domain-vehicles/screens/vehicles/vehicles.detail~manager.json', import.meta.url), 'utf8'));
    file.layout.elements.recalls.essential = true;
    assert.equal(await asVehicles('POST', `/previews/${space}/screens`, { file }), 200);
    await without('garage-upkeep-graph-1', async () => {
      const one = await gql('dana', '{ vehicle(id: "v1") { name recalls(first: 1) { title } serviceRequests(first: 1) { title } } }');
      assert.equal(one.body.data.vehicle.name, '2013 Ford F-150');
      assert.deepEqual(one.body.errors.map((e) => e.path.join('.')).sort(), ['vehicle.recalls', 'vehicle.serviceRequests']);
      assert.ok(one.body.errors.every((e) => e.extensions.code !== 'FORBIDDEN' && !e.extensions.service && !e.message.includes('upkeep')), 'no inside names in an error');
      const list = await gql('dana', '{ v: vehicles(first: 2) { rows { name recalls(first: 1) { title } } } }');
      assert.deepEqual(list.body.errors.map((e) => e.path.join('.')).sort(), ['v.rows.0.recalls', 'v.rows.1.recalls']);
      const screen = await page('dana', 'vehicles.detail', { id: 'v1' });
      assert.deepEqual(screen.body.data.screen.problems.map((p) => p.path).sort(), ['/vehicle/recalls', '/vehicle/serviceRequests']);
      assert.deepEqual(screen.body.data.screen.layout.elements.recalls.unavailable, { rows: 'UNAVAILABLE' });
      // The same page, saying its recalls are essential, is not shown without them.
      const essential = await gql('dana', SCREEN, { id: 'vehicles.detail', params: { id: 'v1' }, ctx: { ...ctx, preview: space } });
      assert.equal(code(essential), 'UNAVAILABLE', JSON.stringify(essential.body));
    });
    await asVehicles('DELETE', `/previews/${space}`);
  });

  it('says the page is not available when the team it is about is down', async () => {
    await without('garage-vehicles-1', async () => {
      const screen = await page('dana', 'vehicles.detail', { id: 'v1' });
      assert.equal(code(screen), 'UNAVAILABLE');
    });
  });

  it('finds a team again after its subgraph comes back at another address', async () => {
    const graph = 'garage-vehicles-1';
    const address = () => docker('inspect', '-f', '{{(index .NetworkSettings.Networks "garage_default").IPAddress}}', graph);
    const ask = () => gql('dana', '{ vehicles(first: 1) { rows { id } } }');
    assert.equal((await ask()).body.data?.vehicles.rows.length, 1);
    const before = await address();
    await without(graph, async () => {
      // Something else takes the freed address, as happens when a container is replaced.
      await docker('run', '-d', '--rm', '--name', 'garage-address-holder', '--network', 'garage_default', 'node:24-alpine', 'sleep', '60');
    });
    try {
      assert.notEqual(await address(), before, 'the subgraph moved');
      let found = false;
      for (let i = 0; i < 20 && !found; i += 1) {
        found = Boolean((await ask()).body.data?.vehicles);
        if (!found) await sleep(1000);
      }
      assert.ok(found, 'the gateway reaches the subgraph at its new address');
    } finally {
      await docker('rm', '-f', 'garage-address-holder');
    }
  });

  it('keeps answering from the last good schema while the screen service is down', async () => {
    await without('garage-screens-1', async () => {
      await sleep(12_000);
      const r = await gql('dana', '{ vehicles(first: 1) { rows { id } } }');
      assert.equal(r.body.data?.vehicles.rows.length, 1, `got ${r.status} ${JSON.stringify(r.body)}`);
    });
  });

  it('uses a newly published schema within seconds, with no restart', async () => {
    const vera = await signIn('vera');
    const registry = (method, path, body) => fetch(`${SUBGRAPHS}/registry${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${vera}` }, ...(body && { body: JSON.stringify(body) }) });
    const mine = (await (await registry('GET', '/graph')).json()).subgraphs.find((s) => s.name === 'vehicles');
    // Deprecated from the start, so that taking it away again is allowed.
    const field = `gatewayProbe${Date.now()}`;
    const added = mine.sdl.replace(/type Query \{/, `type Query {\n  ${field}: String @deprecated(reason: "a test")`);
    assert.equal((await registry('PUT', '/graph/vehicles', { sdl: added, url: mine.url })).status, 200);
    try {
      // A gateway that does not know the field refuses the query itself, with no "data" at all. Once it knows
      // it, the query goes to the subgraph (which does not have the field, as it was never deployed there).
      let learned = false;
      for (let i = 0; i < 25 && !learned; i += 1) {
        await sleep(1000);
        learned = 'data' in (await gql('dana', `{ ${field} }`)).body;
      }
      assert.ok(learned, 'the gateway sends a query for the new field on');
    } finally {
      assert.equal((await registry('PUT', '/graph/vehicles', { sdl: mine.sdl, url: mine.url })).status, 200);
      await sleep(12_000);
    }
  });

  it('limits how often one person may ask, and says when to come back', async () => {
    let limited;
    for (let i = 0; i < 300 && !limited; i += 1) {
      const r = await gql('uma', '{ __typename }');
      if (r.status === 429) limited = r;
    }
    assert.ok(limited, 'the person was limited');
    assert.equal(limited.headers.get('retry-after'), '30');
    assert.equal(code(limited), 'RATE_LIMITED');
    // Someone else is not.
    assert.equal((await gql('dana', '{ __typename }')).status, 200);
  });
});
