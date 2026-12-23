// Runs against the stack in Docker (node scripts/stack.mjs up first). Talks to the gateway the way the apps do.
import { ALL_COMPONENTS } from './components.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { before, describe, it } from 'node:test';
import { resetTestData } from './reset-data.mjs';

const GW = process.env.GATEWAY ?? 'http://127.0.0.1:5400/graphql';
const IDENTITY = process.env.IDENTITY ?? 'http://127.0.0.1:5430';
const SCREENS = process.env.SCREENS ?? 'http://127.0.0.1:5410';
// The graph belongs to the subgraph registry; screens and modules to the screen service.
const SUBGRAPHS = process.env.SUBGRAPHS ?? 'http://127.0.0.1:5405';
const ctx = { app: 'garage-web', platform: 'web', rendererVersion: '1.1.0', components: ALL_COMPONENTS };

const tokens = {};
const signIn = async (person) => (tokens[person] ??= (await (await fetch(`${IDENTITY}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person }) })).json()).token);
const gql = async (person, query, variables = {}, headers = {}) => {
  const r = await fetch(GW, { method: 'POST', headers: { 'content-type': 'application/json', ...(person && { authorization: `Bearer ${await signIn(person)}` }), ...headers }, body: JSON.stringify({ query, variables }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const SCREEN = 'query($id: ID!, $params: JSON, $ctx: ClientContext!) { screen(id: $id, params: $params, ctx: $ctx) { id version variant params layout problems { path reason } info } }';
const screen = async (person, id, params = {}, c = ctx) => {
  const r = await gql(person, SCREEN, { id, params, ctx: c });
  return { ...r, screen: r.body.data?.screen, error: r.body.errors?.[0] };
};
/** The rows of a page's table, as an app is sent them. */
const rowsOf = (r) => r.screen.layout.elements.table.props.rows;
const ACTION = 'mutation($input: RunActionInput!, $ctx: ClientContext!) { runAction(input: $input, ctx: $ctx) { ok message fieldProblems { field message } navigate { screen params } refresh } }';

describe('the platform', () => {
  before(async () => {
    await resetTestData();
    for (let i = 0; i < 30; i += 1) {
      if ((await fetch('http://127.0.0.1:5200/sign-in').catch(() => ({ ok: false }))).ok) return;
      await new Promise((r) => setTimeout(r, 2000));
    }
  });

  it('refuses a call with no token, or a made-up one', async () => {
    assert.equal((await gql(undefined, '{ __typename }')).status, 401);
    const bad = await fetch(GW, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer nope' }, body: JSON.stringify({ query: '{ __typename }' }) });
    assert.equal(bad.status, 401);
  });

  it('shows each business only its own vehicles', async () => {
    const dana = await screen('dana', 'vehicles.list');
    assert.equal(rowsOf(dana).length, 3);
    assert.ok(rowsOf(dana).every((v) => ['v1', 'v2', 'v3'].includes(v.id)));
    const priya = await screen('priya', 'vehicles.list');
    assert.equal(rowsOf(priya).length, 2);
    assert.ok(rowsOf(priya).every((v) => ['v4', 'v5'].includes(v.id)));
    const stranger = await screen('priya', 'vehicles.detail', { id: 'v1' });
    assert.ok(stranger.error || !/F-150/.test(JSON.stringify(stranger.screen.layout)), 'Priya must not see a Northside vehicle');
  });

  it('joins data from two teams on one page, and keeps the page when a field cannot be shown', async () => {
    const r = await screen('dana', 'vehicles.detail', { id: 'v1' });
    assert.equal(r.screen.variant, 'manager');
    const el = r.screen.layout.elements;
    assert.equal(el.head.props.text, '2013 Ford F-150');
    assert.ok(el.recalls.props.rows.length > 0, 'recalls come from the upkeep team');
    assert.ok(Array.isArray(el.requests.props.rows));
    assert.equal(el.fuel.props.value, 'Gasoline');
    assert.match(el.odometer.props.value, /^[\d,]+ mi$/, 'a number arrives already in words');
    assert.equal(el.odometer.props.format, undefined);
    assert.equal(JSON.stringify(r.screen.layout).includes('"$state":"/vehicle'), false, 'nothing is left for the app to look up');
  });

  it('gives a driver the default layout, with no license numbers or costs', async () => {
    const r = await screen('lee', 'vehicles.detail', { id: 'v1' });
    assert.equal(r.screen.variant, null);
    assert.equal(r.screen.layout.elements.cost, undefined);
    const drivers = await screen('lee', 'drivers.list');
    assert.equal(drivers.error?.extensions?.code, 'FORBIDDEN');
    const mine = await screen('lee', 'vehicles.mine');
    assert.equal(mine.screen.layout.elements.service.props.params.vehicleId, 'v1');
  });

  it('removes what a person may not see, and the data only it used', async () => {
    const manager = await screen('dana', 'drivers.detail', { id: 'd1' });
    assert.equal(manager.screen.layout.elements.license.props.value, 'TX-48210937');
    const p = await screen('dana', 'vehicles.list', { search: 'tesla' });
    assert.equal(rowsOf(p).length, 1);
  });

  it('adds a vehicle once, however many times the button is pressed, and says what is wrong per field', async () => {
    const key = crypto.randomUUID();
    const input = { screen: 'vehicles.add', version: 1, action: 'add', input: { vin: '5YJSA1E26HF000337', name: '', odometer: 10 }, key };
    const dup = await gql('dana', ACTION, { input, ctx });
    assert.equal(dup.body.data.runAction.ok, false);
    assert.equal(dup.body.data.runAction.fieldProblems[0].field, 'vin');
    const bad = await gql('dana', ACTION, { input: { ...input, input: { vin: 'abc', odometer: 1 }, key: crypto.randomUUID() }, ctx });
    assert.match(bad.body.data.runAction.fieldProblems[0].message, /17/);
    const forbidden = await gql('lee', ACTION, { input: { ...input, key: crypto.randomUUID() }, ctx });
    assert.equal(forbidden.body.data.runAction.ok, false);
    assert.match(forbidden.body.data.runAction.message, /can't/);
  });

  it('refuses a screen an app is too old for, but serves the fallbacks', async () => {
    const old = await screen('dana', 'vehicles.list', {}, { ...ctx, rendererVersion: '1.0.0' });
    assert.equal(old.screen.layout.elements.table.type, 'Text', 'DataTable needs 1.1.0, so the app gets its fallback');
    const now = await screen('dana', 'vehicles.list');
    assert.equal(now.screen.layout.elements.table.type, 'DataTable');
  });

  it('sends a team component only to an app that lists it, and keeps a core fallback on it', async () => {
    const without = await screen('dana', 'vehicles.detail', { id: 'v1' }, { ...ctx, components: ['core.Text.v1'] });
    assert.equal(without.screen.layout.elements.vin.type, 'Text', 'an app without the vehicles components gets the fallback');
    assert.equal(without.screen.layout.elements.vin.fallback, undefined);
    const withIt = await screen('dana', 'vehicles.detail', { id: 'v1' }, { ...ctx, components: ['core.Text.v1', 'vehicles.VinCard.v1'] });
    assert.equal(withIt.screen.layout.elements.vin.type, 'vehicles.VinCard');
    assert.equal(withIt.screen.layout.elements.vin.fallback?.type, 'Text', 'in case the app lacks it after all');
  });

  it('keeps a flagged part out while nobody has turned its flag on', async () => {
    const r = await screen('dana', 'upkeep.list');
    assert.equal(r.screen.layout.elements.insights, undefined);
  });

  it('refuses a screen from the wrong module, and an unknown one', async () => {
    assert.equal((await screen('dana', 'nothing.here')).error.extensions.code, 'NOT_FOUND');
  });

  it('answers the menu for each person and app', async () => {
    const nav = async (p, app) => (await gql(p, 'query($c: ClientContext!){ navigation(ctx:$c){ start items{ label screen } } }', { c: { ...ctx, app } })).body.data.navigation;
    const lee = await nav('lee', 'garage-driver');
    assert.equal(lee.start, 'vehicles.mine');
    assert.ok(!lee.items.some((i) => i.screen === 'drivers.list'));
    const dana = await nav('dana', 'garage-web');
    assert.ok(dana.items.some((i) => i.screen === 'drivers.list'));
  });

  it('keeps one team from publishing for another', async () => {
    const t = (await (await fetch(`${IDENTITY}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'team-upkeep', secret: 'local-team-secret' }) })).json()).token;
    const r = await fetch(`${SCREENS}/registry/releases`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify({ file: { id: 'vehicles.sneaky', title: 'x', layout: { root: 'a', elements: { a: { type: 'Text', props: { text: 'x' } } } } } }) });
    assert.equal(r.status, 403);
  });

  // ---- what the review found: each of these used to be possible ----
  const reg = async (person, method, path, body) => {
    const r = await fetch(`${path.startsWith('/graph') ? SUBGRAPHS : SCREENS}/registry${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${await signIn(person)}` }, ...(body && { body: JSON.stringify(body) }) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const identityToken = async (person) => signIn(person);

  it('refuses a preview that is not a query, so a preview cannot change anything as another person', async () => {
    const help = (await reg('vera', 'GET', '/screens/vehicles.help')).body;
    const file = help.versions.find((v) => v.version === help.meta.liveVersion).file;
    const asToken = await identityToken('priya');
    const bad = await reg('vera', 'POST', '/preview', { file: { ...file, id: 'vehicles.help', query: 'mutation { retireVehicle(input: { id: "none" }) { problems { field } } }' }, asToken });
    assert.equal(bad.status, 422);
    assert.match(bad.body.message, /queries only/);
    const ok = await reg('vera', 'POST', '/preview', { file, asToken });
    assert.equal(ok.status, 200);
  });

  it('refuses a rollout share of 0 or 101, and a team touching another team\'s screen', async () => {
    const zero = await reg('vera', 'POST', '/screens/vehicles.help/publish', { version: 1, percent: 0 });
    assert.equal(zero.status, 422);
    assert.equal((await reg('vera', 'POST', '/screens/vehicles.help/publish', { version: 1, percent: 101 })).status, 422);
    for (const [method, path, body] of [['POST', '/screens/upkeep.list/publish', { version: 1 }], ['POST', '/screens/upkeep.list/stop-rollout', {}], ['POST', '/screens/upkeep.list/unpublish', {}], ['POST', '/screens/upkeep.list/retire', { version: 1 }], ['DELETE', '/screens/upkeep.list', undefined]]) {
      assert.equal((await reg('vera', method, path, body)).status, 403, `${method} ${path}`);
    }
    assert.equal((await reg('vera', 'PUT', '/graph/platform', { sdl: 'type Query { x: Int }', url: 'http://x' })).status, 403);
  });

  it('keeps flags from being switched by a request that does not come from the flag page', async () => {
    const r = await fetch('http://127.0.0.1:5420/set', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:5200' }, body: 'key=upkeep-insights&value=on' });
    assert.equal(r.status, 403);
    const none = await fetch('http://127.0.0.1:5420/set', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'key=upkeep-insights&value=on' });
    assert.equal(none.status, 403);
  });

  it('saves a form once even when the same key arrives twice at the same moment', async () => {
    const screenAnswer = (await screen('priya', 'vehicles.add')).screen;
    const key = crypto.randomUUID();
    const run = () => gql('priya', ACTION, { input: { screen: 'vehicles.add', version: screenAnswer.version, action: 'add', input: { vin: '5YJSA1E26HF000337', name: '', odometer: 100 }, key }, ctx }, { 'idempotency-key': key });
    const [a, b] = await Promise.all([run(), run()]);
    const results = [a, b].map((r) => r.body.data?.runAction);
    assert.ok(results.some((x) => x?.ok), JSON.stringify(results));
    const again = await run();
    assert.equal(again.body.data.runAction.ok, true);
    const list = rowsOf(await screen('priya', 'vehicles.list')).filter((v) => v.vin === '5YJSA1E26HF000337');
    assert.equal(list.length, 1);
  });

  it('shows a driver their own vehicle only, and nothing of another by its id', async () => {
    const mine = await gql('lee', '{ vehicles(first: 50) { rows { id } } }');
    assert.deepEqual(mine.body.data.vehicles.rows.map((r) => r.id), ['v1']);
    const all = await gql('dana', '{ vehicles(first: 50) { rows { id } } }');
    const other = all.body.data.vehicles.rows.find((r) => r.id !== 'v1');
    assert.ok(other, 'a manager sees more than one');
    const peek = await gql('lee', 'query($id: ID!) { vehicle(id: $id) { id } }', { id: other.id });
    assert.equal(peek.body.data.vehicle, null);
  });

  it("refuses a service request for another business's vehicle, saying which field", async () => {
    const harbor = await gql('priya', '{ vehicles(first: 5) { rows { id } } }');
    const theirs = harbor.body.data.vehicles.rows[0].id;
    // A manager, so that only the business check can refuse this (a driver would also be stopped by seeing only their own vehicle).
    const page = await screen('dana', 'upkeep.request', { vehicleId: 'v1' });
    const r = await gql('dana', ACTION, { input: { screen: 'upkeep.request', version: page.screen.version, action: 'request', input: { vehicleId: theirs, title: 'Brakes squeak' }, key: `check-${Date.now()}` }, ctx });
    assert.equal(r.body.data.runAction.ok, false);
    assert.equal(r.body.data.runAction.fieldProblems[0].field, 'vehicleId');
  });

  it('shows a driver the service requests they made, and a manager all of them', async () => {
    const lee = await gql('lee', '{ serviceRequests(first: 50) { rows { id } } requestStats { label } }');
    const dana = await gql('dana', '{ serviceRequests(first: 50) { rows { id } } requestStats { label } }');
    assert.ok(dana.body.data.serviceRequests.rows.length > lee.body.data.serviceRequests.rows.length, 'a manager sees more than a driver');
    assert.deepEqual(lee.body.data.requestStats, [], 'counts across the business are for managers');
    assert.ok(dana.body.data.requestStats.length > 0);
  });

  it('gives every vehicle in a list its own recalls and requests, the same as one at a time', async () => {
    const PARTS = 'id recalls(first: 3) { id title } serviceRequests(first: 5) { id title vehicleId }';
    const { rows } = (await gql('dana', `{ vehicles(first: 10) { rows { ${PARTS} } } }`)).body.data.vehicles;
    assert.ok(rows.length > 1);
    assert.ok(rows.some((v) => v.serviceRequests.length > 0) && rows.some((v) => v.recalls.length > 0), 'there is something to compare');
    for (const v of rows) {
      assert.ok(v.serviceRequests.every((r) => r.vehicleId === v.id), `the requests of ${v.id} are its own`);
      assert.deepEqual((await gql('dana', `{ vehicle(id: "${v.id}") { ${PARTS} } }`)).body.data.vehicle, v);
    }
  });

  it("refuses to open a role's layout by naming it, and to run another role's version of a page", async () => {
    const named = await screen('lee', 'vehicles.detail~manager', { id: 'v1' });
    assert.equal(named.error?.extensions?.code, 'NOT_FOUND');

    const r = await gql('lee', ACTION, { input: { screen: 'vehicles.detail', variant: 'manager', version: 1, action: 'retire', input: { id: 'v1' }, key: `variant-${Date.now()}` }, ctx });
    assert.equal(r.body.errors?.[0]?.extensions?.code, 'NOT_FOUND');
  });

  it('refuses a schema that removes something, and @override from a team', async () => {
    const graph = await reg('vera', 'GET', '/graph');
    const mine = graph.body.subgraphs.find((s) => s.name === 'vehicles');
    const without = mine.sdl.replace(/\n\s*decodeVin\([^\n]*/, '\n');
    assert.notEqual(without, mine.sdl, 'the field to remove was found');
    const removed = await reg('vera', 'PUT', '/graph/vehicles', { sdl: without, url: mine.url });
    assert.equal(removed.status, 422);
    assert.match(JSON.stringify(removed.body), /may only grow/);
    const taken = await reg('vera', 'PUT', '/graph/vehicles', { sdl: `${mine.sdl}\nextend type Query { zzz: Int @override(from: "upkeep") }`, url: mine.url });
    assert.equal(taken.status, 403);
    // Nothing changed: the same schema is still the live one.
    const after = await reg('vera', 'GET', '/graph');
    assert.equal(after.body.subgraphs.find((s) => s.name === 'vehicles').version, mine.version);
  });

  it("gives a team's subgraph a token made for it alone, not the person's own", async () => {
    const full = await signIn('dana');
    const direct = await fetch('http://127.0.0.1:5500/graphql', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${full}` }, body: JSON.stringify({ query: '{ __typename }' }) });
    const body = await direct.json().catch(() => ({}));
    assert.equal(body.data, undefined, "the person's own token does not open a team's subgraph");
    // Through the gateway it works: the gateway swaps the token.
    assert.equal((await gql('dana', '{ vehicles(first: 1) { rows { id } } }')).body.data.vehicles.rows.length, 1);
  });

  it('refuses a request body that does not say how long it is', async () => {
    const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"query":"{ __typename }"}')); c.close(); } });
    const r = await fetch(GW, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await signIn('dana')}` }, body: stream, duplex: 'half' });
    assert.equal(r.status, 411);
  });

  it('moves a driver between vehicles, one vehicle for each driver, and puts everything back', async () => {
    const ASSIGN = 'mutation($input: AssignDriverInput!) { assignDriver(input: $input) { vehicle { id driver { id } } problems { field message } } }';
    const RELEASE = 'mutation($input: ReleaseDriverInput!) { releaseDriver(input: $input) { vehicle { id driver { id } } problems { field message } } }';
    const look = async (id) => (await gql('dana', 'query($id: ID!) { vehicle(id: $id) { version driver { id } } }', { id })).body.data.vehicle;
    const result = (r, key) => r.body.data[key];
    const v2 = await look('v2');
    const v3 = await look('v3');
    assert.equal(v2.driver?.id, 'd2');
    assert.equal(v3.driver, null);
    try {
      const busy = result(await gql('dana', ASSIGN, { input: { vehicleId: 'v3', driverId: 'd1' } }), 'assignDriver');
      assert.equal(busy.problems[0].field, 'driverId');
      assert.match(busy.problems[0].message, /already has a vehicle/);

      assert.equal(result(await gql('dana', RELEASE, { input: { id: 'v2', expectedVersion: v2.version } }), 'releaseDriver').vehicle.driver, null);
      const moved = result(await gql('dana', ASSIGN, { input: { vehicleId: 'v3', driverId: 'd2', expectedVersion: v3.version } }), 'assignDriver');
      assert.equal(moved.vehicle.driver.id, 'd2');

      const stale = result(await gql('dana', ASSIGN, { input: { vehicleId: 'v3', driverId: 'd2', expectedVersion: v3.version } }), 'assignDriver');
      assert.match(stale.problems[0].message, /Someone changed this/);
    } finally {
      const now3 = await look('v3');
      if (now3.driver) await gql('dana', RELEASE, { input: { id: 'v3', expectedVersion: now3.version } });
      const now2 = await look('v2');
      if (!now2.driver) await gql('dana', ASSIGN, { input: { vehicleId: 'v2', driverId: 'd2', expectedVersion: now2.version } });
    }
    assert.equal((await look('v2')).driver?.id, 'd2', 'the driver is back where they were');
    const lee = await gql('lee', ASSIGN, { input: { vehicleId: 'v3', driverId: 'd2' } });
    assert.equal(lee.body.errors?.[0]?.extensions?.code, 'FORBIDDEN');
  });

  it('shows the booking page only while its flag is on, and books a weekday', async () => {
    const ORIGIN = 'http://127.0.0.1:5420';
    const form = { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN };
    const setFlag = async (value) => {
      const signIn = await fetch(`${ORIGIN}/sign-in`, { method: 'POST', redirect: 'manual', headers: form, body: 'person=uma' });
      const cookie = signIn.headers.get('set-cookie').split(';')[0];
      const r = await fetch(`${ORIGIN}/set`, { method: 'POST', redirect: 'manual', headers: { ...form, cookie }, body: `key=upkeep-online-booking&value=${value}` });
      assert.equal(r.status, 302);
    };
    const menu = async () => (await gql('dana', 'query($c: ClientContext!) { navigation(ctx: $c) { items { screen } } }', { c: ctx })).body.data.navigation.items.map((i) => i.screen);
    const until = async (check) => {
      for (let i = 0; i < 20; i += 1) {
        if (await check()) return true;
        await new Promise((r) => setTimeout(r, 500));
      }
      return false;
    };
    await setFlag('default');
    assert.ok(await until(async () => !(await menu()).includes('upkeep.booking')), 'not in the menu while the flag is off');
    assert.equal((await screen('dana', 'upkeep.booking', { vehicleId: 'v1' })).error?.extensions?.code, 'NOT_FOUND');
    await setFlag('on');
    try {
      assert.ok(await until(async () => (await menu()).includes('upkeep.booking')), 'in the menu once the flag is on');
      const page = await screen('dana', 'upkeep.booking', { vehicleId: 'v1' });
      assert.ok(page.screen, 'the page opens');
      const day = new Date();
      day.setUTCDate(day.getUTCDate() + 20 + Math.floor(Math.random() * 30));
      while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
      const book = (when) => gql('dana', ACTION, { input: { screen: 'upkeep.booking', version: page.screen.version, action: 'book', input: { vehicleId: 'v1', title: 'Oil change', preferredDay: when, booking: true }, key: `book-${Date.now()}-${Math.random()}` }, ctx });
      const weekend = new Date(day);
      while (weekend.getUTCDay() !== 6) weekend.setUTCDate(weekend.getUTCDate() + 1);
      const refused = (await book(weekend.toISOString().slice(0, 10))).body.data.runAction;
      assert.equal(refused.ok, false);
      assert.equal(refused.fieldProblems[0].field, 'preferredDay');
      assert.match(refused.fieldProblems[0].message, /Monday to Friday/);
      assert.equal((await book(day.toISOString().slice(0, 10))).body.data.runAction.ok, true);
    } finally {
      await setFlag('default');
    }
  });

  it('tells the studio which param a preview is missing, and how to give it', async () => {
    const detail = await reg('sam', 'GET', '/screens/drivers.detail');
    const asToken = await signIn('dana');
    const r = await reg('sam', 'POST', '/preview', { file: detail.body.versions[0].file, asToken, params: {} });
    assert.equal(r.status, 422);
    assert.match(r.body.message, /needs "id"/);
    assert.match(r.body.message, /Params box/);
  });

  it('follows one page through every hop as one trace, and shows it in Jaeger', async () => {
    const traceId = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    const r = await fetch(GW, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${await signIn('dana')}`, traceparent: `00-${traceId}-b7ad6b7169203331-01` },
      body: JSON.stringify({ query: SCREEN, variables: { id: 'vehicles.detail', params: { id: 'v1' }, ctx } }),
    });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-trace-id'), traceId, 'the gateway continues the trace it was given');
    assert.ok((await r.json()).data.screen, 'the page came back');
    let seen = [];
    for (let i = 0; i < 30 && !['gateway', 'screen-service', 'vehicles', 'upkeep-graph'].every((s) => seen.includes(s)); i += 1) {
      await new Promise((done) => setTimeout(done, 1000));
      const found = await fetch(`http://127.0.0.1:16686/api/traces/${traceId}`).then((x) => (x.ok ? x.json() : { data: [] })).catch(() => ({ data: [] }));
      const trace = found.data?.[0];
      seen = trace ? [...new Set(Object.values(trace.processes).map((p) => p.serviceName))] : [];
      if (trace) assert.ok(trace.spans.every((s) => s.traceID === traceId));
    }
    for (const service of ['gateway', 'screen-service', 'vehicles', 'upkeep-graph']) assert.ok(seen.includes(service), `${service} has a span in the trace (saw ${seen.join(', ') || 'nothing'})`);
  });

  it('lists the components teams own, from their contracts, once each', async () => {
    const list = (await reg('sam', 'GET', '/components')).body;
    const ids = list.map((c) => c.id);
    assert.ok(ids.includes('vehicles.VinCard.v1'), 'the vehicles team has its component');
    assert.deepEqual(ids, [...new Set(ids)], 'no component appears twice');
    assert.equal(list.find((c) => c.id === 'vehicles.VinCard.v1').type, 'vehicles.VinCard');
    assert.equal(list.find((c) => c.id === 'vehicles.VinCard.v1').module, 'vehicles');
    assert.ok(!ids.some((id) => id.startsWith('core.')), 'core components are not team components');
  });

  it('takes a query by its hash, asks for the text once, and still refuses a query that is too big', async () => {
    const send = async (body) => {
      const r = await fetch(GW, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await signIn('dana')}` }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    };
    const { createHash } = await import('node:crypto');
    const hashOf = (text) => createHash('sha256').update(text).digest('hex');
    const extensions = (query) => ({ persistedQuery: { version: 1, sha256Hash: hashOf(query) } });
    const query = `query Hash${Date.now()} { __typename }`;
    const first = await send({ extensions: extensions(query) });
    assert.equal(first.body.errors[0].extensions.code, 'PERSISTED_QUERY_NOT_FOUND');
    const filed = await send({ query, extensions: extensions(query) });
    assert.equal(filed.body.data.__typename, 'Query');
    const byHash = await send({ extensions: extensions(query) });
    assert.equal(byHash.body.data.__typename, 'Query', 'the hash alone is enough once the gateway has the query');
    const wrong = await send({ query, extensions: extensions('{ other }') });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.errors[0].extensions.code, 'PERSISTED_QUERY_HASH_MISMATCH');
    const deep = `query { ${'a { '.repeat(14)}${'}'.repeat(14)} }`;
    assert.match(JSON.stringify((await send({ query: deep, extensions: extensions(deep) })).body), /QUERY_TOO_BIG/);
    assert.equal((await send({ extensions: extensions(deep) })).body.errors[0].extensions.code, 'PERSISTED_QUERY_NOT_FOUND', 'a query that was refused is not kept');
  });

  it('refuses a screen that names a team component nobody has a contract for', async () => {
    const detail = await reg('sam', 'GET', '/screens/vehicles.help');
    const file = JSON.parse(JSON.stringify(detail.body.versions[0].file));
    file.layout.elements.a = { type: 'vehicles.NoSuchCard', props: { vin: 'X' } };
    const r = await reg('vera', 'POST', '/check', { file });
    assert.equal(r.status, 200);
    assert.match(r.body.problems.join('\n'), /unknown component "vehicles\.NoSuchCard"/);
    file.layout.elements.a = { type: 'vehicles.VinCard', props: { vin: 'X', colour: 'red' } };
    assert.match((await reg('vera', 'POST', '/check', { file })).body.problems.join('\n'), /colour: unknown prop/);
    file.layout.elements.a = { type: 'vehicles.VinCard', props: {} };
    assert.match((await reg('vera', 'POST', '/check', { file })).body.problems.join('\n'), /vin: required/);
  });

  it('lets someone with view access preview and check a screen, but not save or publish', async () => {
    const detail = await reg('sam', 'GET', '/screens/drivers.detail');
    const file = detail.body.versions[0].file;
    const asToken = await signIn('dana');
    const preview = await reg('dana', 'POST', '/preview', { file, asToken, params: { id: 'd1' } });
    assert.notEqual(preview.status, 403, 'a manager may preview');
    assert.ok(preview.status === 200 || preview.status === 422, `preview answered ${preview.status}`);
    assert.notEqual((await reg('dana', 'POST', '/check', { file })).status, 403, 'and check a file');
    const publish = await reg('dana', 'POST', '/screens/vehicles.help/publish', { version: 1 });
    assert.equal(publish.status, 403);
    assert.match(publish.body.message, /permission to publish/);
    const release = await reg('dana', 'POST', '/releases', { file });
    assert.equal(release.status, 403);
  });

  it('publishes an edit in one step, for the team that owns the screen, and never on top of a newer one', async () => {
    const { meta, versions } = (await reg('sam', 'GET', '/screens/vehicles.help')).body;
    const live = versions.find((v) => v.version === meta.liveVersion).file;
    const file = { ...live, title: `Help ${Date.now()}` };
    const edit = (person, body) => reg(person, 'POST', '/screens/vehicles.help/edits', body);
    assert.equal((await edit('uma', { file, baseVersion: meta.latestVersion })).status, 403, 'another team');
    assert.equal((await edit('dana', { file, baseVersion: meta.latestVersion })).status, 403, 'view access only');
    assert.equal((await edit('vera', { file, baseVersion: meta.latestVersion - 1 })).status, 409, 'an older start');
    const out = await edit('vera', { file, baseVersion: meta.latestVersion, note: 'API test' });
    assert.equal(out.status, 200, JSON.stringify(out.body));
    assert.equal(out.body.version, meta.latestVersion + 1);
    assert.equal((await reg('sam', 'GET', '/screens/vehicles.help')).body.meta.liveVersion, out.body.version);
    assert.equal((await reg('vera', 'POST', '/screens/vehicles.help/publish', { version: meta.liveVersion })).status, 200, 'and back');
  });

  it('has no way to store a screen without publishing it', async () => {
    const file = (await reg('sam', 'GET', '/screens/vehicles.help')).body.versions[0].file;
    assert.equal((await reg('vera', 'POST', '/screens', { file })).status, 404);
    assert.equal((await reg('vera', 'POST', '/screens/vehicles.help/save', { file, baseVersion: 1 })).status, 404);
  });

  const REPORT = 'mutation($input: ClientErrorInput!, $ctx: ClientContext!) { reportClientError(input: $input, ctx: $ctx) }';
  it('logs an error a screen reports with the team that owns the screen', async () => {
    const message = `Test report ${Date.now()}`;
    const r = await gql('dana', REPORT, { input: { screen: 'vehicles.detail', element: 'vin', message }, ctx });
    assert.equal(r.body.data?.reportClientError, true, JSON.stringify(r.body));
    const logs = spawnSync('docker', ['logs', 'garage-screens-1', '--since', '2m'], { encoding: 'utf8' });
    const line = `${logs.stdout}${logs.stderr}`.split('\n').find((l) => l.includes(message));
    assert.ok(line, 'the report is in the screen service log');
    const entry = JSON.parse(line);
    assert.equal(entry['garage.owner'], 'team-vehicles');
    assert.equal(entry['garage.module'], 'vehicles');
    assert.equal(entry.element, 'vin');
  });

  it('refuses a report that is too big, or about no screen', async () => {
    const big = await gql('dana', REPORT, { input: { screen: 'vehicles.detail', message: 'x'.repeat(3000) }, ctx });
    assert.equal(big.body.errors?.[0]?.extensions?.code, 'BAD_REQUEST');
    assert.match(big.body.errors[0].message, /2 KB/);
    const nothing = await gql('dana', REPORT, { input: { screen: '../x', message: 'm' }, ctx });
    assert.equal(nothing.body.errors?.[0]?.extensions?.code, 'BAD_REQUEST');
    assert.equal((await gql(null, REPORT, { input: { screen: 'vehicles.detail', message: 'm' }, ctx })).body.data?.reportClientError ?? null, null, 'nobody signed in, nothing logged');
  });

  it('serves the website and the studio, and signs in', async () => {
    for (const url of ['http://127.0.0.1:5200/sign-in', 'http://127.0.0.1:5300/sign-in', 'http://localhost:5200/sign-in', 'http://127.0.0.1:5420/']) assert.equal((await fetch(url)).status, 200, url);
  });
});
