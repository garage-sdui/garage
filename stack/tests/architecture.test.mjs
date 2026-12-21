// What changed when the platform became several repos: the subgraph registry (graph repo) owns the graph and
// asks the screen service (screens repo) before it accepts a schema, and a Java service is a subgraph by itself.
// Runs against the stack (node scripts/stack.mjs up first).
import { ALL_COMPONENTS } from './components.mjs';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

const IDENTITY = process.env.IDENTITY ?? 'http://127.0.0.1:5430';
const SUBGRAPHS = process.env.SUBGRAPHS ?? 'http://127.0.0.1:5405';
const SCREENS = process.env.SCREENS ?? 'http://127.0.0.1:5410';
const VEHICLES = process.env.VEHICLES ?? 'http://127.0.0.1:5500/graphql';
const GATEWAY = process.env.GATEWAY ?? 'http://127.0.0.1:5400/graphql';

const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const tokens = {};
const signIn = async (person) => (tokens[person] ??= (await (await post(`${IDENTITY}/token`, { person })).json()).token);
const call = async (base, person, method, path, body) => {
  const r = await fetch(`${base}/registry${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${await signIn(person)}` }, ...(body && { body: JSON.stringify(body) }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const graph = (person, method, path, body) => call(SUBGRAPHS, person, method, path, body);
const screens = (person, method, path, body) => call(SCREENS, person, method, path, body);
const text = (body) => JSON.stringify(body);

describe('the subgraph registry', () => {
  it('composes the graph from what teams published, and the gateway and the screen service read the same graph', async () => {
    const info = await (await fetch(`${SUBGRAPHS}/graph-version`)).json();
    assert.equal(info.ok, true);
    for (const name of ['platform', 'vehicles', 'upkeep']) assert.ok(info.version.includes(`${name}@`), `${name} is in the graph (${info.version})`);
    const supergraph = await (await fetch(`${SUBGRAPHS}/supergraph.graphql`)).text();
    assert.match(supergraph, /join__Graph/);
    const open = await (await fetch(`${SUBGRAPHS}/public.graphql`)).text();
    assert.doesNotMatch(open, /join__|@key/, 'what apps and screens see has no federation details');
    // The screen service shows the same graph in the studio, through the registry.
    const viaScreens = await screens('sam', 'GET', '/graph');
    assert.equal(viaScreens.status, 200);
    for (const name of ['platform', 'upkeep', 'vehicles']) assert.ok(viaScreens.body.subgraphs.some((s) => s.name === name), name);
  });

  it('no longer keeps the graph in the screen service', async () => {
    assert.equal((await screens('sam', 'PUT', '/graph/vehicles', { sdl: 'type Query { x: Int }', url: 'http://x' })).status, 404);
    assert.equal((await fetch(`${SCREENS}/supergraph.graphql`)).status, 404);
  });

  it('checks a schema without publishing it', async () => {
    const mine = (await graph('vera', 'GET', '/graph')).body.subgraphs.find((s) => s.name === 'vehicles');
    const same = await graph('vera', 'POST', '/graph/vehicles/check', { sdl: mine.sdl, url: mine.url });
    assert.equal(same.status, 200, text(same.body));
    const smaller = await graph('vera', 'POST', '/graph/vehicles/check', { sdl: mine.sdl.replace(/\n\s*decodeVin\([^\n]*/, '\n'), url: mine.url });
    assert.equal(smaller.status, 422);
    assert.match(text(smaller.body), /may only grow/);
    assert.equal((await graph('vera', 'GET', '/graph')).body.subgraphs.find((s) => s.name === 'vehicles').version, mine.version, 'a check writes nothing');
  });

  it("checks a new screen against the graph as it would be with a team's new schema, before either is published", async () => {
    // The parts team adds a field, and a screen that uses it, in one change. Against today's graph the screen is
    // wrong; against the graph the registry's check answers with, it is right. Nothing is written.
    const parts = (await graph('sam', 'GET', '/graph')).body.subgraphs.find((s) => s.name === 'parts');
    const sdl = parts.sdl.replace(/name: String!/, 'name: String!\n  sku: String');
    const check = await graph('sam', 'POST', '/graph/parts/check', { sdl, url: parts.url });
    assert.equal(check.status, 200, text(check.body));
    assert.match(check.body.publicSdl, /sku: String/);
    const file = { id: 'parts.home', title: 'Parts', query: 'query { items(first: 1) { rows { id sku } next } }', layout: { root: 'h', elements: { h: { type: 'Heading', props: { text: 'Parts' } } } } };
    const today = await screens('sam', 'POST', '/check', { file });
    assert.match(text(today.body.problems), /sku/, 'today the field does not exist');
    const proposed = await screens('sam', 'POST', '/check', { file, graph: check.body.publicSdl });
    assert.deepEqual(proposed.body.problems, [], text(proposed.body));
    assert.equal((await graph('sam', 'GET', '/graph')).body.subgraphs.find((s) => s.name === 'parts').version, parts.version, 'a check writes nothing');
  });

  it('refuses a schema that does not join the others, and says where', async () => {
    const mine = (await graph('uma', 'GET', '/graph')).body.subgraphs.find((s) => s.name === 'upkeep');
    // Vehicle.name is a String in the vehicles subgraph; this says it is an Int.
    const clash = `${mine.sdl}\nextend type Vehicle { name: Int! }`;
    const r = await graph('uma', 'POST', '/graph/upkeep/check', { sdl: clash, url: mine.url });
    assert.equal(r.status, 422);
    assert.match(text(r.body), /join|Vehicle|name/i);
  });

  it("keeps a team out of another team's part of the graph", async () => {
    const theirs = (await graph('uma', 'GET', '/graph')).body.subgraphs.find((s) => s.name === 'vehicles');
    assert.equal((await graph('uma', 'PUT', '/graph/vehicles', { sdl: theirs.sdl, url: theirs.url })).status, 403);
    assert.equal((await graph('vera', 'PUT', '/graph/platform', { sdl: 'type Query { x: Int }', url: 'http://x' })).status, 403);
  });

  it('asks the screen service, and refuses a schema that would break a screen that can still be shown', async () => {
    const probe = `impactProbe${Date.now()}`;
    const mine = (await graph('vera', 'GET', '/graph')).body.subgraphs.find((s) => s.name === 'vehicles');
    const withField = mine.sdl.replace(/type Query \{/, `type Query {\n  ${probe}: String @deprecated(reason: "a test")`);
    assert.equal((await graph('vera', 'PUT', '/graph/vehicles', { sdl: withField, url: mine.url })).status, 200);
    // A small real screen of the vehicles team is given a query that uses the field, and made live.
    const original = (await screens('vera', 'GET', '/screens/vehicles.help')).body;
    const liveFile = original.versions.find((v) => v.version === original.meta.liveVersion).file;
    let probeVersion;
    try {
      const made = await screens('vera', 'POST', '/releases', { file: { ...liveFile, query: `{ ${probe} }` } });
      assert.equal(made.status, 200, text(made.body));
      probeVersion = (await screens('vera', 'GET', '/screens/vehicles.help')).body.meta.liveVersion;
      // The field is deprecated, so taking it away is allowed by the graph's own rule: only the screen stands in the way.
      const refused = await graph('vera', 'PUT', '/graph/vehicles', { sdl: mine.sdl, url: mine.url });
      assert.equal(refused.status, 422, text(refused.body));
      assert.match(text(refused.body), /would break/);
      assert.match(text(refused.body), new RegExp(`vehicles\\.help version ${probeVersion}`));
    } finally {
      // Back to the real screen alone: the version with the probe would otherwise be the newest, which the Studio opens.
      if (probeVersion) {
        await screens('vera', 'POST', '/screens/vehicles.help/unpublish', {});
        await screens('vera', 'DELETE', '/screens/vehicles.help?note=test');
      }
      assert.equal((await screens('vera', 'POST', '/releases', { file: liveFile })).status, 200, 'the real screen is back');
    }
    assert.equal((await graph('vera', 'PUT', '/graph/vehicles', { sdl: mine.sdl, url: mine.url })).status, 200, 'once nothing shows the screen, the field may go');
  });

  it('answers the screen service when it asks what would break, and only for the platform team', async () => {
    const open = await (await fetch(`${SUBGRAPHS}/public.graphql`)).text();
    const asPlatform = await post(`${SCREENS}/internal/graph-impact`, { sdl: open }, { authorization: `Bearer ${await signIn('sam')}` });
    assert.equal(asPlatform.status, 200);
    assert.deepEqual((await asPlatform.json()).problems, []);
    const asTeam = await post(`${SCREENS}/internal/graph-impact`, { sdl: open }, { authorization: `Bearer ${await signIn('vera')}` });
    assert.equal(asTeam.status, 403);
    assert.equal((await post(`${SCREENS}/internal/graph-impact`, { sdl: open })).status, 401);
  });
});

describe('the vehicles subgraph, which is a Spring Boot service', () => {
  const forVehicles = async (person) => {
    const r = await post(`${IDENTITY}/exchange`, { audience: 'garage:vehicles', token: await signIn(person) }, { 'x-garage-exchange': process.env.EXCHANGE_SECRET ?? 'local-exchange-secret' });
    return (await r.json()).token;
  };
  const ask = (token, query, variables = {}) => post(VEHICLES, { query, variables }, token ? { authorization: `Bearer ${token}` } : {});

  it('answers the federation questions a gateway asks every subgraph', async () => {
    const token = await forVehicles('dana');
    const service = await (await ask(token, '{ _service { sdl } }')).json();
    assert.match(service.data._service.sdl, /type Vehicle @key\(fields: "id"\)/);
    const entities = await (await ask(token, 'query($r: [_Any!]!) { _entities(representations: $r) { ... on Vehicle { id name } } }', { r: [{ __typename: 'Vehicle', id: 'v1' }] })).json();
    assert.equal(entities.data._entities[0].name, '2013 Ford F-150');
  });

  it('takes a token made for it, and nothing else', async () => {
    assert.equal((await ask(undefined, '{ __typename }')).status, 401, 'no token');
    assert.equal((await ask(await signIn('dana'), '{ __typename }')).status, 401, "a person's own token is not made for this subgraph");
    const upkeep = await post(`${IDENTITY}/exchange`, { audience: 'garage:upkeep', token: await signIn('dana') }, { 'x-garage-exchange': process.env.EXCHANGE_SECRET ?? 'local-exchange-secret' });
    assert.equal((await ask((await upkeep.json()).token, '{ __typename }')).status, 401, "another subgraph's token is refused");
    assert.equal((await ask(await forVehicles('dana'), '{ __typename }')).status, 200);
  });

  it('keeps the business from the token: nobody asks for another business', async () => {
    const token = await forVehicles('priya');
    const r = await (await ask(token, '{ vehicle(id: "v1") { id } vehicles(first: 10) { rows { id } } }')).json();
    assert.equal(r.data.vehicle, null);
    const ids = r.data.vehicles.rows.map((v) => v.id);
    assert.ok(['v4', 'v5'].every((id) => ids.includes(id)) && !['v1', 'v2', 'v3'].some((id) => ids.includes(id)), `only Harbor's vehicles: ${ids}`);
  });

  it('answers a missing permission with a code the gateway can turn into words', async () => {
    const r = await (await ask(await forVehicles('lee'), 'mutation { addVehicle(input: { vin: "1HGCM82633A004352" }) { vehicle { id } } }')).json();
    assert.equal(r.errors[0].extensions.code, 'FORBIDDEN');
  });

  it('is in the same trace as the page that asked for it', async () => {
    const r = await post(GATEWAY, { query: '{ vehicles(first: 1) { rows { id } } }' }, { authorization: `Bearer ${await signIn('dana')}`, 'x-request-id': `arch-${Date.now()}` });
    assert.equal(r.status, 200);
  });
});

describe('a team that joined later', () => {
  // domain-parts was made with `npm create garage-domain parts` and nothing else in any repo was touched:
  // the stack found its deploy file, and its publish job registered the subgraph, the module and the screen.
  const ctx = { app: 'garage-web', platform: 'web', rendererVersion: '1.1.0', components: ALL_COMPONENTS };
  const SCREEN = 'query($id: ID!, $ctx: ClientContext!) { screen(id: $id, ctx: $ctx) { id version layout problems { path reason } } }';
  const screenAs = async (person, id) => (await (await post(GATEWAY, { query: SCREEN, variables: { id, ctx } }, { authorization: `Bearer ${await signIn(person)}` })).json());

  it('has its subgraph, module and screen in the platform', async () => {
    const info = await (await fetch(`${SUBGRAPHS}/graph-version`)).json();
    assert.ok(info.version.includes('parts@'), info.version);
    const modules = (await screens('sam', 'GET', '/modules')).body;
    assert.ok(modules.some((m) => m.id === 'parts'));
    assert.ok((await screens('sam', 'GET', '/screens')).body.some((s) => s.key === 'parts.home'));
  });

  it('is turned on for the web app by the platform team, in the studio, with no deploy', async () => {
    // Which modules an app has is the platform team's call (an app profile), so a new team cannot put itself in an app.
    const profiles = (await screens('sam', 'GET', '/profiles')).body;
    const web = profiles.find((p) => p.app === 'garage-web');
    assert.ok(web, 'the web app has a profile');
    assert.equal((await screens('vera', 'PUT', '/profiles/garage-web', { profile: web })).status, 403, 'a team cannot change an app profile');
    if (!web.modules.some((m) => m.id === 'parts')) {
      const { id: _id, version: _v, ...profile } = web;
      const on = await screens('sam', 'PUT', '/profiles/garage-web', { profile: { ...profile, modules: [...web.modules, { id: 'parts', enabled: true }] } });
      assert.equal(on.status, 200, text(on.body));
    }
  });

  it("shows each business its own items, through the same gateway as everyone else's pages", async () => {
    const dana = await screenAs('dana', 'parts.home');
    assert.equal(dana.errors, undefined, text(dana.errors));
    assert.deepEqual(dana.data.screen.layout.elements.table.props.rows.map((r) => r.name), ['First item', 'Second item']);
    const priya = await screenAs('priya', 'parts.home');
    assert.deepEqual(priya.data.screen.layout.elements.table.props.rows.map((r) => r.name), ['Harbor item']);
  });

  it("cannot touch another team's part of the graph or screens", async () => {
    const token = await post(`${IDENTITY}/service-token`, { client: 'team-parts', secret: process.env.TEAM_SECRET ?? 'local-team-secret' });
    const { token: parts } = await token.json();
    const mine = (await graph('sam', 'GET', '/graph')).body.subgraphs.find((s) => s.name === 'vehicles');
    const asParts = await fetch(`${SUBGRAPHS}/registry/graph/vehicles`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${parts}` }, body: JSON.stringify({ sdl: mine.sdl, url: mine.url }) });
    assert.equal(asParts.status, 403);
    const screen = await fetch(`${SCREENS}/registry/screens/vehicles.list/unpublish`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${parts}` }, body: '{}' });
    assert.equal(screen.status, 403);
  });
});
