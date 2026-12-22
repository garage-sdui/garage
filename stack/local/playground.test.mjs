// A page for reading the schema and trying queries. It must not switch introspection on in the product, and no
// other web page may use it to read data.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { getIntrospectionQuery } from 'graphql';
import { startPlayground } from './playground.mjs';

const asked = [];
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
const json = (res, body) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
const read = async (req) => { let text = ''; for await (const chunk of req) text += chunk; return text ? JSON.parse(text) : {}; };

let platform; let playground; let base;
before(async () => {
  platform = createServer(async (req, res) => {
    const body = await read(req);
    if (req.url === '/public.graphql') return res.end('type Query { vehicle(id: ID!): String }');
    if (req.url === '/people') return json(res, [{ id: 'dana', name: 'Dana', role: 'manager' }]);
    if (req.url === '/registry/graph') {
      asked.push({ authorization: req.headers.authorization, path: req.url });
      return json(res, { subgraphs: [
        { name: 'vehicles', version: 3, url: 'http://vehicles:5500/graphql', sdl: 'extend schema @link(url: "https://specs.apollo.dev/federation/v2.5", import: ["@key"])\n"A car."\ntype Vehicle @key(fields: "id") { id: ID! "A sentence for people." name: String! }\nenum Status { active retired }\ntype Query { "One vehicle." vehicle(id: ID!): Vehicle vehicles(first: Int!, after: String): [Vehicle!]! }' },
        { name: 'upkeep', version: 7, url: 'http://upkeep:5600/graphql', sdl: 'extend schema @link(url: "https://specs.apollo.dev/federation/v2.5", import: ["@key", "@external", "@requires"])\ntype Vehicle @key(fields: "id") { id: ID! name: String! @external recalls(first: Int!): [String!] @requires(fields: "name") }\ntype Mutation { requestService(vehicleId: ID!): String }' },
      ] });
    }
    if (req.url === '/token') return json(res, { token: `token-of-${body.person}` });
    asked.push({ authorization: req.headers.authorization, body });
    return json(res, { data: { vehicle: 'Ford' } });
  });
  const url = await listen(platform);
  playground = await startPlayground({ port: 0, gateway: `${url}/graphql`, identity: url, schema: `${url}/public.graphql` });
  base = `http://127.0.0.1:${playground.port}`;
});
after(async () => { await playground?.stop(); platform.closeAllConnections(); platform.close(); });

const post = (body, headers = {}) => fetch(`${base}/graphql`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-garage-person': 'dana', ...headers }, body: JSON.stringify(body) });

describe('the playground', () => {
  it('serves the page and everything the page loads, from this computer', async () => {
    const page = await (await fetch(base)).text();
    const assets = [...page.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => m[1]);
    assert.equal(assets.length, 4);
    for (const asset of assets) {
      assert.ok(asset.startsWith('/assets/'), asset);
      assert.equal((await fetch(`${base}${asset}`)).status, 200, asset);
    }
  });

  it('answers the schema questions itself, so the product keeps introspection off', async () => {
    asked.length = 0;
    const answer = await (await post({ query: getIntrospectionQuery() })).json();
    assert.ok(answer.data.__schema.types.some((t) => t.name === 'Query'));
    assert.equal(asked.length, 0);
  });

  it('sends every other query to the gateway as the chosen person', async () => {
    asked.length = 0;
    const answer = await (await post({ query: '{ vehicle(id: "v1") }' })).json();
    assert.deepEqual(answer.data, { vehicle: 'Ford' });
    assert.equal(asked[0].authorization, 'Bearer token-of-dana');
    assert.equal(asked[0].body.query, '{ vehicle(id: "v1") }');
  });

  it('lists what each subgraph exposes, read with a studio sign-in and no more', async () => {
    asked.length = 0;
    const list = await (await fetch(`${base}/subgraphs`)).json();
    assert.deepEqual(list.map((s) => [s.name, s.version, s.url]), [['vehicles', 3, 'http://vehicles:5500/graphql'], ['upkeep', 7, 'http://upkeep:5600/graphql']]);
    assert.equal(asked[0].authorization, 'Bearer token-of-sam');

    const [vehicles, upkeep] = list;
    assert.deepEqual(vehicles.roots.map((r) => [r.kind, r.fields.map((f) => f.signature)]), [['Query', ['vehicle(id: ID!): Vehicle', 'vehicles(first: Int!, after: String): [Vehicle!]!']]]);
    assert.equal(vehicles.roots[0].fields[0].description, 'One vehicle.');
    assert.deepEqual(upkeep.roots.map((r) => [r.kind, r.fields.map((f) => f.name)]), [['Mutation', ['requestService']]]);

    // A type both teams write is shown with who else writes it, and a field taken from the other team is marked.
    const vehicle = (s) => s.types.find((t) => t.name === 'Vehicle');
    assert.deepEqual(vehicle(vehicles).also, ['upkeep']);
    assert.deepEqual(vehicle(vehicles).keys, ['id']);
    assert.deepEqual(vehicle(vehicles).fields.map((f) => [f.name, f.external]), [['id', false], ['name', false]]);
    assert.deepEqual(vehicle(upkeep).fields.map((f) => [f.name, f.external]), [['id', false], ['name', true], ['recalls', false]]);
    assert.equal(vehicle(upkeep).fields[2].signature, 'recalls(first: Int!): [String!]');
    assert.deepEqual(vehicles.types.find((t) => t.name === 'Status').fields.map((f) => f.name), ['active', 'retired']);
    assert.ok(!vehicles.types.some((t) => t.name === 'Query'), 'the root types are listed apart');
  });

  it('has a way to open that list on the page', async () => {
    const page = await (await fetch(base)).text();
    assert.match(page, /id="subgraphs"/);
    assert.match(page, /fetch\('\/subgraphs'\)/);
  });

  it('refuses another web page: another origin, another host name, or a form post', async () => {
    asked.length = 0;
    assert.equal((await post({ query: '{ x }' }, { origin: 'http://evil.example' })).status, 403);
    assert.equal((await fetch(`${base}/graphql`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"query":"{ x }"}' })).status, 415);
    const status = await new Promise((done) => request({ host: '127.0.0.1', port: playground.port, path: '/people', headers: { host: 'evil.example' } }, (res) => done(res.statusCode)).end());
    assert.equal(status, 403);
    assert.equal(asked.length, 0);
  });
});
