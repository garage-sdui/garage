// The Node router must do what the Rust router's config and script do (graph/apps/router).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { composeServices } from '@apollo/composition';
import { parse } from 'graphql';
import { startRouter } from './router.mjs';

const seen = {};
const fake = (name, answer) => createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const asked = JSON.parse(body);
  seen[name] = { headers: req.headers, ...asked };
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(answer(asked)));
});
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

const link = 'extend schema @link(url: "https://specs.apollo.dev/federation/v2.5", import: ["@key"])';
const platformSdl = `${link}\n type Query { hello: String }`;
const vehiclesSdl = `${link}\n type Query { vehicle: Vehicle } type Vehicle @key(fields: "id") { id: ID! name: String }`;
const upkeepSdl = `${link}\n type Vehicle @key(fields: "id") { id: ID! service: String }`;

let platform; let vehicles; let upkeep; let ports; let router; let file;
const supergraph = () => {
  // Addresses as they are published inside Docker: the router must find the service on this computer by its port.
  const result = composeServices([
    { name: 'platform', url: `http://screens:${ports.platform}/graphql`, typeDefs: parse(platformSdl) },
    { name: 'vehicles', url: `http://vehicles:${ports.vehicles}/graphql`, typeDefs: parse(vehiclesSdl) },
    { name: 'upkeep', url: `http://upkeep-graph:${ports.upkeep}/graphql`, typeDefs: parse(upkeepSdl) },
  ]);
  assert.equal(result.errors, undefined);
  return result.supergraphSdl;
};
const ask = async (query, headers = {}) => {
  const response = await fetch(`http://127.0.0.1:${router.port}/graphql`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ query }) });
  return { status: response.status, body: await response.json() };
};
const caller = { authorization: 'Bearer person', 'x-garage-token-vehicles': 'for-vehicles', 'x-garage-token-upkeep': 'for-upkeep', 'idempotency-key': 'k1', 'x-garage-inner': 'screen-service', 'x-other': 'no' };

before(async () => {
  platform = fake('platform', () => ({ data: { hello: 'hi' } }));
  vehicles = fake('vehicles', () => ({ data: { vehicle: { __typename: 'Vehicle', id: 'v1', name: 'Ford' } } }));
  upkeep = fake('upkeep', () => ({ data: { _entities: [{ service: 'done' }] } }));
  ports = { platform: await listen(platform), vehicles: await listen(vehicles), upkeep: await listen(upkeep) };
  file = join(mkdtempSync(join(tmpdir(), 'garage-router-')), 'supergraph.graphql');
  writeFileSync(file, supergraph());
  router = await startRouter({ supergraphFile: file, port: 0, healthPort: 0, pollMs: 100 });
});
after(async () => {
  await router?.stop();
  for (const server of [platform, vehicles, upkeep]) { server.closeAllConnections(); server.close(); }
});

describe('the Node router', () => {
  it('joins one query across two teams', async () => {
    const { body } = await ask('{ vehicle { name service } }', caller);
    assert.deepEqual(body.data, { vehicle: { name: 'Ford', service: 'done' } });
    assert.equal(body.errors, undefined);
  });

  it('gives each team the token made for it, and nothing else of the caller', () => {
    assert.equal(seen.vehicles.headers.authorization, 'Bearer for-vehicles');
    assert.equal(seen.upkeep.headers.authorization, 'Bearer for-upkeep');
    assert.equal(seen.vehicles.headers['idempotency-key'], 'k1');
    for (const header of ['x-other', 'x-garage-inner', 'x-garage-token-upkeep']) assert.equal(seen.vehicles.headers[header], undefined, header);
  });

  it('gives the platform the person’s own token and says the call is a screen’s own', async () => {
    await ask('{ hello }', caller);
    assert.equal(seen.platform.headers.authorization, 'Bearer person');
    assert.equal(seen.platform.headers['x-garage-inner'], 'screen-service');
    assert.equal(seen.platform.headers['idempotency-key'], 'k1');
  });

  it('does not call a team it has no token for', async () => {
    delete seen.vehicles;
    const { status, body } = await ask('{ vehicle { name } }', { authorization: 'Bearer person' });
    assert.equal(status, 200);
    assert.equal(seen.vehicles, undefined);
    assert.equal(body.errors[0].extensions.code, 'UNAVAILABLE');
    assert.equal(body.errors[0].extensions.service, 'vehicles');
  });

  it('keeps what a subgraph said, naming the subgraph as the Rust router does', async () => {
    const old = vehicles.listeners('request')[0];
    vehicles.removeAllListeners('request');
    vehicles.on('request', (req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: { vehicle: null }, errors: [{ message: 'No.', path: ['vehicle'], extensions: { code: 'FORBIDDEN' } }] })); });
    const { body } = await ask('{ vehicle { name } }', caller);
    vehicles.removeAllListeners('request');
    vehicles.on('request', old);
    assert.equal(body.errors[0].message, 'No.');
    assert.equal(body.errors[0].extensions.code, 'FORBIDDEN');
    assert.equal(body.errors[0].extensions.service, 'vehicles');
    assert.equal(body.errors[0].extensions.serviceName, undefined);
    assert.equal(body.errors[0].extensions.stacktrace, undefined);
  });

  it('says which subgraph did not answer, in the router’s own code', async () => {
    const old = upkeep.listeners('request')[0];
    upkeep.removeAllListeners('request');
    upkeep.on('request', (req) => req.socket.destroy());
    const { body } = await ask('{ vehicle { name service } }', caller);
    upkeep.removeAllListeners('request');
    upkeep.on('request', old);
    assert.equal(body.data.vehicle.name, 'Ford');
    assert.equal(body.errors[0].extensions.code, 'SUBREQUEST_HTTP_ERROR');
    assert.equal(body.errors[0].extensions.service, 'upkeep');
  });

  it('refuses introspection', async () => {
    const { body } = await ask('{ __schema { queryType { name } } }', caller);
    assert.equal(body.data?.__schema, undefined);
    assert.equal(body.errors[0].extensions.code, 'INTROSPECTION_DISABLED');
  });

  it('answers the health check the gateway asks', async () => {
    const response = await fetch(`http://127.0.0.1:${router.healthPort}/health`);
    assert.equal(response.status, 200);
  });

  it('loads the schema again when the file changes', async () => {
    const before = (await ask('{ vehicle { colour } }', caller)).body;
    assert.ok(before.errors?.length);
    const result = composeServices([
      { name: 'vehicles', url: `http://vehicles:${ports.vehicles}/graphql`, typeDefs: parse(`${link}\n type Query { vehicle: Vehicle } type Vehicle @key(fields: "id") { id: ID! colour: String }`) },
    ]);
    writeFileSync(file, result.supergraphSdl);
    let body;
    for (let i = 0; i < 40; i += 1) {
      await new Promise((r) => setTimeout(r, 100));
      body = (await ask('{ vehicle { colour } }', caller)).body;
      if (!body.errors) break;
    }
    assert.equal(body.errors, undefined);
  });
});
