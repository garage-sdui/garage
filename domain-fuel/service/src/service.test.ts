import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { checkAnswer, compareRoutes, type OpenApi } from '@garage/subgraph-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// These tests use their own table in the team's own database, and a stand-in for OpenStreetMap: never the real one.
// Start the database first: docker compose up -d fuel-db (or let CI start it).
// FUEL_STORE=memory runs the same tests against the store used when there is no database (running without Docker).
process.env.NODE_ENV = 'test';
process.env.STATIONS_OFFLINE = '0';
process.env.STATIONS_PATIENCE_MS = '300';
process.env.DYNAMO_TABLE = `garage_fuel_test_${Date.now()}`;
process.env.DYNAMO_ENDPOINT ??= 'http://127.0.0.1:5820';
const SECRET = (process.env.INTERNAL_SECRET ??= 'test-secret');

let base = '';
let server: Server;
const outside = { asked: [] as string[], delay: 0, answer: { status: 200, body: {} as unknown } };
const osm = createServer((req, res) => {
  let text = '';
  req.on('data', (d) => (text += d));
  req.on('end', () => { outside.asked.push(new URLSearchParams(text).get('data') ?? ''); const { status, body } = outside.answer; setTimeout(() => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); }, outside.delay); });
});

const MANAGER = 'fuel:read,fuel:log,fuel:manage';
const DRIVER = 'fuel:read,fuel:log';
interface Init { method?: string; body?: unknown; tenant?: string; sub?: string; key?: string; secret?: string | null; permissions?: string }
const call = (path: string, init: Init = {}) =>
  fetch(`${base}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init.secret !== null && { 'x-garage-internal': init.secret ?? SECRET }), 'x-garage-tenant': init.tenant ?? 'northside', 'x-garage-sub': init.sub ?? 'dana', 'x-garage-permissions': init.permissions ?? MANAGER, ...(init.key && { 'idempotency-key': init.key }) },
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
  });
const json = async <T>(path: string, init?: Init) => (await (await call(path, init)).json()) as T;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const fill = (more: Record<string, unknown> = {}) => ({ vehicleId: 'x1', stationName: 'Shell', filledOn: daysAgo(1), odometer: 5000, gallons: 10, pricePerGallon: 3, grade: 'regular', full: true, ...more });
type Rows = { rows: { id: string; tenant: string; loggedBy: string; odometer: number }[]; next: string | null };

beforeAll(async () => {
  await new Promise<void>((r) => osm.listen(0, '127.0.0.1', () => r()));
  process.env.OVERPASS_URL = `http://127.0.0.1:${(osm.address() as { port: number }).port}`;
  const { migrate } = await import('./store.js');
  const { app } = await import('./server.js');
  await migrate();
  await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', () => r()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}, 60_000);
afterAll(() => { server?.close(); osm.close(); });

describe('who may call', () => {
  it('refuses a call without the internal secret', async () => {
    expect((await call('/logs', { secret: null })).status).toBe(401);
    expect((await call('/logs', { secret: 'wrong' })).status).toBe(401);
  });
  it('refuses a person without the permission, for every route', async () => {
    for (const [method, path] of [['GET', '/stations?lat=1&lng=1'], ['GET', '/logs'], ['POST', '/logs'], ['GET', '/logs/by-vehicle?ids=v1'], ['GET', '/draft'], ['PUT', '/draft'], ['DELETE', '/draft']] as const) {
      expect((await call(path, { method, permissions: '' })).status, `${method} ${path}`).toBe(403);
    }
    expect((await call('/logs', { method: 'POST', permissions: 'fuel:read', body: fill() })).status).toBe(403);
  });
});

describe('fill-ups', () => {
  it('saves one with its cost, for its own business only', async () => {
    const saved = await call('/logs', { method: 'POST', tenant: 'a', body: fill({ gallons: 12.5, pricePerGallon: 3.199 }) });
    expect(saved.status).toBe(201);
    expect(((await saved.json()) as { log: unknown }).log).toMatchObject({ total: 39.99, tenant: 'a', loggedBy: 'dana' });
    expect((await json<Rows>('/logs', { tenant: 'a' })).rows).toHaveLength(1);
    expect((await json<Rows>('/logs', { tenant: 'b' })).rows).toEqual([]);
    expect((await json<Rows>('/logs?vehicleId=x1', { tenant: 'b' })).rows).toEqual([]);
  });
  it('takes who logged it and for which business from the call, never from what was sent', async () => {
    const saved = await json<{ log: { tenant: string; loggedBy: string; total: number } }>('/logs', { method: 'POST', tenant: 'own', sub: 'lee', body: fill({ tenant: 'other', loggedBy: 'dana', total: 0.01 }) });
    expect(saved.log).toMatchObject({ tenant: 'own', loggedBy: 'lee', total: 30 });
  });
  it('refuses miles that go backwards, and saves nothing', async () => {
    await call('/logs', { method: 'POST', tenant: 'odo', body: fill({ filledOn: daysAgo(5), odometer: 6000 }) });
    const refused = await call('/logs', { method: 'POST', tenant: 'odo', body: fill({ odometer: 5999 }) });
    expect(refused.status).toBe(422);
    expect(((await refused.json()) as { problems: { field: string }[] }).problems.map((p) => p.field)).toEqual(['odometer']);
    expect((await json<Rows>('/logs', { tenant: 'odo' })).rows).toHaveLength(1);
  });
  it('saves once when the same key comes twice, and refuses the key for something else', async () => {
    const key = `k-${Date.now()}`;
    const [one, two] = [await json<{ log: { id: string } }>('/logs', { method: 'POST', tenant: 'idem', key, body: fill() }), await json<{ log: { id: string } }>('/logs', { method: 'POST', tenant: 'idem', key, body: fill() })];
    expect(two.log.id).toBe(one.log.id);
    expect((await json<Rows>('/logs', { tenant: 'idem' })).rows).toHaveLength(1);
    expect((await call('/logs', { method: 'POST', tenant: 'idem', key, body: fill({ odometer: 9999 }) })).status).toBe(409);
  });
  it('takes a corrected form with the same key after a refusal', async () => {
    const key = `fix-${Date.now()}`;
    expect((await call('/logs', { method: 'POST', tenant: 'fix', key, body: fill({ gallons: 0 }) })).status).toBe(422);
    expect((await call('/logs', { method: 'POST', tenant: 'fix', key, body: fill() })).status).toBe(201);
  });
  it('shows a driver their own only, and no totals', async () => {
    await call('/logs', { method: 'POST', tenant: 'crew', sub: 'ann', permissions: DRIVER, body: fill({ odometer: 100 }) });
    await call('/logs', { method: 'POST', tenant: 'crew', sub: 'bob', permissions: DRIVER, body: fill({ odometer: 200 }) });
    const ann = { tenant: 'crew', sub: 'ann', permissions: DRIVER };
    expect((await json<Rows>('/logs', ann)).rows.map((r) => r.loggedBy)).toEqual(['ann']);
    const seen = await json<{ vehicles: { rows: { loggedBy: string }[]; summary: unknown }[] }>('/logs/by-vehicle?ids=x1', ann);
    expect(seen.vehicles[0]).toMatchObject({ rows: [{ loggedBy: 'ann' }], summary: null });
    expect((await json<{ vehicles: { summary: unknown }[] }>('/logs/by-vehicle?ids=x1', { tenant: 'crew' })).vehicles[0]!.summary).toMatchObject({ fills: 2, spent: 60 });
  });
  it('gives pages that do not overlap', async () => {
    for (let i = 0; i < 3; i += 1) await call('/logs', { method: 'POST', tenant: 'pages', body: fill({ odometer: 100 + i }) });
    const one = await json<Rows>('/logs?first=2', { tenant: 'pages' });
    const two = await json<Rows>(`/logs?first=2&after=${one.next}`, { tenant: 'pages' });
    expect([...one.rows, ...two.rows].map((r) => r.odometer)).toEqual([102, 101, 100]);
    expect(two.next).toBeNull();
  });
  it('answers at most 50 vehicles at once', async () => expect((await call(`/logs/by-vehicle?ids=${Array.from({ length: 51 }, (_, i) => `v${i}`).join(',')}`)).status).toBe(400));
});

describe('a draft', () => {
  const lee = { tenant: 'draft', sub: 'lee', permissions: DRIVER };
  it('is kept as typed for one person, and goes when the fill-up is saved', async () => {
    await call('/draft', { ...lee, method: 'PUT', body: { step: 2, odometer: '98,2oops', full: false, role: 'admin' } });
    expect((await json<{ draft: unknown }>('/draft', lee)).draft).toEqual({ step: 2, odometer: '98,2oops', full: false });
    expect((await json<{ draft: unknown }>('/draft', { ...lee, sub: 'dana' })).draft).toBeNull();
    await call('/logs', { ...lee, method: 'POST', body: fill() });
    expect((await json<{ draft: unknown }>('/draft', lee)).draft).toBeNull();
  });
  it('can be thrown away', async () => {
    await call('/draft', { ...lee, method: 'PUT', body: { step: 1 } });
    await call('/draft', { ...lee, method: 'DELETE' });
    expect((await json<{ draft: unknown }>('/draft', lee)).draft).toBeNull();
  });
});

describe('stations', () => {
  type Found = { rows: { id: string; name: string; miles: number }[]; recorded: boolean };
  // Another place for every run and test: what was asked once is kept in the database.
  const spot = (n: number) => `lat=${(10 + n + Math.random()).toFixed(2)}`;
  it('come from OpenStreetMap, nearest first, each once, and are asked for once', async () => {
    const at = spot(1);
    const lat = Number(at.slice(4));
    outside.answer = { status: 200, body: { elements: [{ type: 'way', id: 2, center: { lat: lat + 0.02, lon: 20 }, tags: { brand: 'Far' } }, { type: 'node', id: 1, lat, lon: 20, tags: { name: 'Near', 'addr:housenumber': '1', 'addr:street': 'Main' } }, { type: 'node', id: 3 }, { type: 'way', id: 4, center: { lat: lat + 0.0001, lon: 20 }, tags: { name: 'near' } }] } };
    outside.asked = [];
    const one = await json<Found>(`/stations?${at}&lng=20`);
    expect(one).toMatchObject({ recorded: false, rows: [{ id: 'node/1', name: 'Near', address: '1 Main', miles: 0 }, { id: 'way/2', name: 'Far', address: null }] });
    expect(one.rows).toHaveLength(2);
    await call(`/stations?${at}&lng=20`);
    expect(outside.asked).toHaveLength(1);
  });
  it('are kept when they come too late, for the next look', async () => {
    const at = spot(5);
    outside.answer = { status: 200, body: { elements: [{ type: 'node', id: 9, lat: Number(at.slice(4)), lon: 20, tags: { name: 'Late' } }] } };
    outside.delay = 700;
    expect((await json<Found>(`/stations?${at}&lng=20`)).recorded).toBe(true);
    outside.delay = 0;
    await expect.poll(async () => await json<Found>(`/stations?${at}&lng=20`), { timeout: 5000 }).toMatchObject({ recorded: false, rows: [{ name: 'Late' }] });
  });
  it('refuses a call that does not say where', async () => {
    for (const q of ['', 'lat=abc&lng=1', 'lat=91&lng=1', 'lat=1']) expect((await call(`/stations?${q}`)).status, q).toBe(400);
  });
  // Last: after a failure the outside service is left alone for a minute.
  it('are the recorded ones, and say so, when OpenStreetMap does not answer; then it is left alone for a while', async () => {
    outside.answer = { status: 504, body: {} };
    outside.asked = [];
    // Just off the centre by a different amount each run, so no kept answer is found.
    const austin = `lat=${(30.25 + Math.random() / 30).toFixed(2)}&lng=${(-97.76 + Math.random() / 30).toFixed(2)}`;
    const found = await json<Found>(`/stations?${austin}&miles=4`);
    expect(found.recorded).toBe(true);
    // It is asked a second time, as it said no at once. After that it is left alone.
    await expect.poll(() => outside.asked.length, { timeout: 3000 }).toBe(2);
    await new Promise((r) => setTimeout(r, 200));
    expect(found.rows.length).toBeGreaterThan(5);
    expect(await json<Found>(`/stations?${spot(3)}&lng=20`)).toEqual({ rows: [], recorded: true });
    expect(outside.asked).toHaveLength(2);
  });
});

describe('the contract in contracts/fuel.openapi.json', () => {
  const contract = JSON.parse(readFileSync('contracts/fuel.openapi.json', 'utf8')) as OpenApi;
  it('lists exactly the routes the service has', async () => {
    const { app } = await import('./server.js');
    expect(compareRoutes(app, contract)).toEqual([]);
  });
  it('describes every answer the service gives, field by field', async () => {
    const t = { tenant: 'contract' };
    const first = { ...t, method: 'POST', key: `c-${Date.now()}`, body: fill({ stationId: 'node/1', lat: 30, lng: -97 }) };
    const cases: [string, string, string, number, Init?][] = [
      ['GET', '/health', '/health', 200],
      ['POST', '/logs', '/logs', 201, first],
      ['POST', '/logs', '/logs', 409, { ...first, body: fill({ gallons: 11 }) }],
      ['POST', '/logs', '/logs', 422, { ...t, method: 'POST', body: {} }],
      ['GET', '/logs', '/logs', 200, t],
      ['GET', '/logs', '/logs', 403, { ...t, permissions: '' }],
      ['GET', '/logs/by-vehicle?ids=x1,none', '/logs/by-vehicle', 200, t],
      ['GET', '/stations?lat=30.27&lng=-97.74', '/stations', 200, t],
      ['GET', '/stations', '/stations', 400, t],
      ['PUT', '/draft', '/draft', 200, { ...t, method: 'PUT', body: { step: 1 } }],
      ['GET', '/draft', '/draft', 200, t],
      ['DELETE', '/draft', '/draft', 200, { ...t, method: 'DELETE' }],
    ];
    const wrong: string[] = [];
    for (const [method, url, template, status, init] of cases) {
      const response = await call(url, { ...init, method });
      expect(response.status, `${method} ${url}`).toBe(status);
      wrong.push(...checkAnswer(contract, method, template, status, await response.json()));
    }
    expect(wrong).toEqual([]);
  });
});
