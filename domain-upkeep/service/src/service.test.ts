import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { checkAnswer, compareRoutes, type OpenApi } from '@garage/subgraph-kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// These tests use their own table in the team's own database and never call an outside service.
// Start the database first: docker compose up -d upkeep-db (or let CI start it).
process.env.NODE_ENV = 'test';
process.env.NHTSA_OFFLINE = '1';
process.env.DYNAMO_TABLE = `garage_upkeep_test_${Date.now()}`;
process.env.DYNAMO_ENDPOINT ??= 'http://127.0.0.1:5620';
// UPKEEP_STORE=memory runs the same tests against the store used when there is no database (running without Docker).

const SECRET = (process.env.INTERNAL_SECRET ??= 'test-secret');
let base = '';
let server: Server;

/** A manager's permissions, unless a test says otherwise. */
const MANAGER = 'upkeep:read,upkeep:request,upkeep:manage';
const call = (path: string, init: { method?: string; body?: unknown; tenant?: string; sub?: string; key?: string; secret?: string | null; permissions?: string } = {}) =>
  fetch(`${base}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      ...(init.secret !== null && { 'x-garage-internal': init.secret ?? SECRET }),
      'x-garage-tenant': init.tenant ?? 'northside',
      'x-garage-permissions': init.permissions ?? MANAGER,
      ...(init.sub && { 'x-garage-sub': init.sub }),
      ...(init.key && { 'idempotency-key': init.key }),
    },
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
  });

beforeAll(async () => {
  const { migrate } = await import('./store.js');
  const { app } = await import('./server.js');
  await migrate();
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
const ownTable = process.env.DYNAMO_TABLE;
afterAll(async () => {
  server?.close();
  if (process.env.UPKEEP_STORE !== 'memory') await dropTable(ownTable);
});
/** The tests remove their own tables: DynamoDB Local keeps them, and allows only five indexes being built at once. */
async function dropTable(TableName: string) {
  const { DeleteTableCommand, DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
  const raw = new DynamoDBClient({ region: 'us-east-1', endpoint: process.env.DYNAMO_ENDPOINT!, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });
  await raw.send(new DeleteTableCommand({ TableName }));
}

describe('who may call', () => {
  it('refuses a call that does not carry the internal secret', async () => {
    expect((await call('/requests', { secret: null })).status).toBe(401);
    expect((await call('/requests', { secret: 'wrong' })).status).toBe(401);
  });
});

describe('permissions, checked again in the service', () => {
  it('refuses a person without the permission a call needs', async () => {
    expect((await call('/requests', { permissions: '' })).status).toBe(403);
    expect((await call('/requests', { method: 'POST', permissions: 'upkeep:read', body: { vehicleId: 'v1', title: 'Brakes' } })).status).toBe(403);
    expect((await call('/recalls?make=FORD&model=F-150&year=2013', { permissions: '' })).status).toBe(403);
  });

  it('shows someone who does not manage upkeep their own requests only, whatever the query asks', async () => {
    const driver = 'upkeep:read,upkeep:request';
    await call('/requests', { method: 'POST', tenant: 'own-a', sub: 'ann', permissions: driver, body: { vehicleId: 'v1', title: 'Ann asked' } });
    await call('/requests', { method: 'POST', tenant: 'own-a', sub: 'bob', permissions: driver, body: { vehicleId: 'v1', title: 'Bob asked' } });
    const titles = async (path: string) => ((await (await call(path, { tenant: 'own-a', sub: 'ann', permissions: driver })).json()) as { rows: { title: string }[] }).rows.map((r) => r.title);
    expect(await titles('/requests')).toEqual(['Ann asked']);
    expect(await titles('/requests?requestedBy=bob')).toEqual(['Ann asked']);
    expect(await titles('/requests?vehicleId=v1')).toEqual(['Ann asked']);
    expect(((await (await call('/requests/stats', { tenant: 'own-a', sub: 'ann', permissions: driver })).json()) as { rows: unknown[] }).rows).toEqual([]);
  });
});

describe('service requests', () => {
  it('creates a request, lists it for its own business only, and counts it', async () => {
    const created = await call('/requests', { method: 'POST', tenant: 'sample-a', body: { vehicleId: 'v1', title: 'Squeaky brakes' } });
    expect(created.status).toBe(201);
    const mine = (await (await call('/requests', { tenant: 'sample-a' })).json()) as { rows: { title: string }[] };
    expect(mine.rows.map((r) => r.title)).toContain('Squeaky brakes');
    const theirs = (await (await call('/requests', { tenant: 'sample-b' })).json()) as { rows: unknown[] };
    expect(theirs.rows).toEqual([]);
    const stats = (await (await call('/requests/stats', { tenant: 'sample-a' })).json()) as { rows: { label: string; count: number }[] };
    expect(stats.rows.find((r) => r.label.toLowerCase().includes('request'))?.count ?? 0).toBeGreaterThan(0);
  });

  it('can list only the requests one person made', async () => {
    await call('/requests', { method: 'POST', tenant: 'sample-e', body: { vehicleId: 'v1', title: 'Mine alone' }, sub: 'ann' });
    await call('/requests', { method: 'POST', tenant: 'sample-e', body: { vehicleId: 'v1', title: 'Somebody elses' }, sub: 'bob' });
    const ann = (await (await call('/requests?requestedBy=ann', { tenant: 'sample-e' })).json()) as { rows: { title: string }[] };
    expect(ann.rows.map((r) => r.title)).toEqual(['Mine alone']);
    const all = (await (await call('/requests', { tenant: 'sample-e' })).json()) as { rows: unknown[] };
    expect(all.rows).toHaveLength(2);
  });

  it('says what is wrong with a request, field by field', async () => {
    const response = await call('/requests', { method: 'POST', body: { vehicleId: '', title: 'x' } });
    expect(response.status).toBe(422);
    const fields = ((await response.json()) as { problems: { field: string }[] }).problems.map((p) => p.field);
    expect(fields).toEqual(expect.arrayContaining(['vehicleId', 'title']));
  });

  it('creates one request when the same press arrives twice with the same key', async () => {
    const key = `key-${Date.now()}`;
    const body = { vehicleId: 'v1', title: 'Oil change' };
    const one = await call('/requests', { method: 'POST', tenant: 'sample-c', body, key });
    const two = await call('/requests', { method: 'POST', tenant: 'sample-c', body, key });
    expect(one.status).toBe(201);
    expect(two.status).toBe(201);
    expect(((await one.json()) as { request: { id: string } }).request.id).toBe(((await two.json()) as { request: { id: string } }).request.id);
    const all = (await (await call('/requests', { tenant: 'sample-c' })).json()) as { rows: unknown[] };
    expect(all.rows).toHaveLength(1);
  });

  it('refuses the same key with different values', async () => {
    const key = `key-diff-${Date.now()}`;
    await call('/requests', { method: 'POST', tenant: 'sample-d', body: { vehicleId: 'v1', title: 'First thing' }, key });
    const other = await call('/requests', { method: 'POST', tenant: 'sample-d', body: { vehicleId: 'v1', title: 'Something else' }, key });
    expect(other.status).toBe(409);
  });
});

describe('the requests of several vehicles in one call', () => {
  type Answer = { vehicles: { vehicleId: string; rows: { title: string; vehicleId: string }[] }[] };
  const add = (tenant: string, vehicleId: string, title: string, sub = 'dana') => call('/requests', { method: 'POST', tenant, sub, body: { vehicleId, title } });
  const titles = (a: Answer) => a.vehicles.map((v) => [v.vehicleId, v.rows.map((r) => r.title)]);

  it('gives each vehicle its own requests, newest first, in the order asked', async () => {
    for (const [vehicle, title] of [['v1', 'One a'], ['v2', 'Two a'], ['v1', 'One b'], ['v3', 'Not asked for']] as const) await add('many-a', vehicle, title);
    await add('many-other', 'v1', 'Another business');
    const response = await call('/requests/by-vehicle?ids=v2,v1,v9&first=5', { tenant: 'many-a' });
    expect(response.status).toBe(200);
    expect(titles((await response.json()) as Answer)).toEqual([['v2', ['Two a']], ['v1', ['One b', 'One a']], ['v9', []]]);
    expect(titles((await (await call('/requests/by-vehicle?ids=v1&first=1', { tenant: 'many-a' })).json()) as Answer)).toEqual([['v1', ['One b']]]);
  });

  it('shows someone who does not manage upkeep the requests they made', async () => {
    await add('many-b', 'v1', 'Ann asked', 'ann');
    await add('many-b', 'v1', 'Bob asked', 'bob');
    const response = await call('/requests/by-vehicle?ids=v1', { tenant: 'many-b', sub: 'ann', permissions: 'upkeep:read' });
    expect(titles((await response.json()) as Answer)).toEqual([['v1', ['Ann asked']]]);
    expect((await call('/requests/by-vehicle?ids=v1', { permissions: '' })).status).toBe(403);
  });

  it('takes at most 50 vehicles', async () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `v${i}`).join(',');
    expect((await call(`/requests/by-vehicle?ids=${ids(50)}`)).status).toBe(200);
    expect((await call(`/requests/by-vehicle?ids=${ids(51)}`)).status).toBe(400);
  });
});

// How the database is read; the store in memory has no database.
describe.skipIf(process.env.UPKEEP_STORE === 'memory')('reading one vehicle from the database', () => {
  it('reads the requests of that vehicle, not every request of the business', async () => {
    const { addRequest, db } = await import('./db.js');
    const base = { tenant: 'big', title: 'Tires', notes: '', status: 'requested' as const, requestedOn: '2026-12-01', requestedBy: 'dana', estimatedDays: 1 };
    for (let i = 0; i < 30; i += 1) await addRequest({ ...base, id: `big${i}`, vehicleId: i < 2 ? 'mine' : `other${i}` });
    const send = vi.spyOn(db, 'send');
    const read = async (path: string) => {
      send.mockClear();
      const answer = await (await call(path, { tenant: 'big' })).json();
      const results = await Promise.all(send.mock.results.map((r) => r.value as Promise<{ ScannedCount?: number }>));
      return { answer, read: results.reduce((n, r) => n + (r.ScannedCount ?? 0), 0) };
    };
    const one = await read('/requests?vehicleId=mine');
    expect((one.answer as { rows: unknown[] }).rows).toHaveLength(2);
    expect(one.read).toBe(2);
    expect((await read('/requests/by-vehicle?ids=mine,other5')).read).toBe(3);
    send.mockRestore();
  });

  it('adds the index to a table made before it, and finds what was already there', async () => {
    vi.resetModules();
    vi.stubEnv('DYNAMO_TABLE', `garage_upkeep_old_${Date.now()}`);
    const { CreateTableCommand, DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
    const { PutCommand } = await import('@aws-sdk/lib-dynamodb');
    const old = await import('./db.js');
    const raw = new DynamoDBClient({ region: 'us-east-1', endpoint: process.env.DYNAMO_ENDPOINT!, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });
    const key = (name: string, KeyType: 'HASH' | 'RANGE') => ({ AttributeName: name, KeyType });
    await raw.send(new CreateTableCommand({ TableName: process.env.DYNAMO_TABLE, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [key('pk', 'HASH'), key('sk', 'RANGE')] }));
    await old.db.send(new PutCommand({ TableName: process.env.DYNAMO_TABLE, Item: { pk: 'T#north', sk: 'R#kept', seq: 1, id: 'kept', tenant: 'north', vehicleId: 'v1', title: 'Kept', notes: '', status: 'done', requestedOn: '2026-01-01', requestedBy: 'lee', estimatedDays: 1 } }));
    await old.migrate();
    await old.migrate();
    const page = await old.listRequests('north', { status: '', vehicleId: 'v1', first: 5, after: 0 });
    expect(page.rows.map((r) => r.title)).toEqual(['Kept']);
    expect((await raw.send(new (await import('@aws-sdk/client-dynamodb')).DescribeTableCommand({ TableName: process.env.DYNAMO_TABLE }))).Table?.GlobalSecondaryIndexes?.map((i) => i.IndexName)).toEqual(['by-vehicle']);
    await dropTable(process.env.DYNAMO_TABLE!);
    vi.unstubAllEnvs();
    vi.resetModules();
  }, 20_000);
});

/** A date this many days away or the first weekday after it, as 2026-12-21. */
const weekday = (daysAway: number, want: 'weekday' | 'saturday' = 'weekday') => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAway);
  while (want === 'weekday' ? [0, 6].includes(d.getUTCDay()) : d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

describe('booking a service day', () => {
  const book = (tenant: string, day: string, title = 'Oil change') => call('/requests', { method: 'POST', tenant, body: { vehicleId: 'v1', title, preferredDay: day, booking: true } });
  const problemOf = async (response: Response) => JSON.stringify(await response.json());

  it('books a weekday in the next 60 days, and the request is scheduled for that day', async () => {
    const day = weekday(3);
    const response = await book('book-a', day);
    expect(response.status).toBe(201);
    const { request } = (await response.json()) as { request: { status: string; scheduledFor: string } };
    expect(request).toMatchObject({ status: 'scheduled', scheduledFor: day });
  });

  it('refuses today, a weekend, a day too far away, a date that does not exist, and no day at all', async () => {
    expect(await problemOf(await book('book-b', new Date().toISOString().slice(0, 10)))).toContain('from tomorrow');
    expect(await problemOf(await book('book-b', weekday(3, 'saturday')))).toContain('Monday to Friday');
    expect(await problemOf(await book('book-b', weekday(80)))).toContain('60 days');
    expect(await problemOf(await book('book-b', '2026-02-31'))).toContain('not a real date');
    expect(await problemOf(await book('book-b', ''))).toContain('Pick the day');
  });

  it('keeps three bookings a day, and says the day is full', async () => {
    const day = weekday(5);
    for (const title of ['One', 'Two', 'Three']) expect((await book('book-c', day, title)).status).toBe(201);
    const fourth = await book('book-c', day, 'Four');
    expect(fourth.status).toBe(422);
    expect(await problemOf(fourth)).toContain('That day is full');
    // Another business has its own days.
    expect((await book('book-d', day, 'Other business')).status).toBe(201);
  });

  it('keeps the limit when many people book the same day at once', async () => {
    const day = weekday(7);
    const answers = await Promise.all(Array.from({ length: 8 }, (_, i) => book('book-f', day, `At once ${i}`)));
    expect(answers.filter((a) => a.status === 201)).toHaveLength(3);
    expect(answers.filter((a) => a.status === 422)).toHaveLength(5);
  });

  it('is not a booking when the request says nothing about booking: no day is needed', async () => {
    const response = await call('/requests', { method: 'POST', tenant: 'book-e', body: { vehicleId: 'v1', title: 'Just a request' } });
    expect(((await response.json()) as { request: { status: string } }).request.status).toBe('requested');
  });
});

describe('recalls', () => {
  it('uses the recorded answer when the outside service is switched off, and says so', async () => {
    const response = await call('/recalls?make=FORD&model=F-150&year=2013&first=3');
    const body = (await response.json()) as { rows: unknown[]; recorded: boolean };
    expect(body.recorded).toBe(true);
    expect(Array.isArray(body.rows)).toBe(true);
  });
});

describe('the recalls of several cars in one call', () => {
  const FORD = { make: 'FORD', model: 'F-150', year: 2013 };
  type Answer = { cars: { rows: { id: string }[]; recorded: boolean; message?: string }[] };
  const ask = async (cars: unknown[], first = 3) => call('/recalls/by-car', { method: 'POST', body: { cars, first } });

  it('answers each car in the order asked', async () => {
    const one = (await (await call('/recalls?make=FORD&model=F-150&year=2013&first=3')).json()) as { rows: unknown[] };
    const response = await ask([{ make: 'Nobody', model: 'Makes', year: 2020 }, FORD]);
    expect(response.status).toBe(200);
    const { cars } = (await response.json()) as Answer;
    expect(one.rows.length).toBeGreaterThan(0);
    expect(cars.map((c) => c.rows)).toEqual([[], one.rows]);
  });

  it('says which car could not be answered, and still answers the others', async () => {
    await ask([FORD]);
    vi.stubEnv('NHTSA_DOWN', '1');
    const { cars } = (await (await ask([FORD, { make: 'Never', model: 'Asked', year: 2021 }])).json()) as Answer;
    vi.unstubAllEnvs();
    expect(cars[0]!.rows.length).toBeGreaterThan(0);
    expect(cars[0]!.message).toBeUndefined();
    expect(cars[1]).toMatchObject({ rows: [], message: 'The recall source is down.' });
  });

  it('refuses what is not a list of at most 50 cars, and a person without the permission', async () => {
    expect((await ask(Array.from({ length: 51 }, () => FORD))).status).toBe(400);
    expect((await call('/recalls/by-car', { method: 'POST', body: {} })).status).toBe(400);
    expect((await call('/recalls/by-car', { method: 'POST', body: { cars: [FORD] }, permissions: '' })).status).toBe(403);
  });
});

describe('the week in the workshop', () => {
  const WEEK = '2027-01-04';
  type Week = { week: string; version: number; jobs: { request: { id: string; status: string }; bay: number; start: number; length: number }[]; waiting: { id: string }[]; stale?: boolean; problems?: { field: string; message: string }[] };
  const add = async (tenant: string, vehicleId: string, title: string) => ((await (await call('/requests', { method: 'POST', tenant, sub: 'dana', body: { vehicleId, title } })).json()) as { request: { id: string } }).request.id;
  const read = async (tenant: string, week = WEEK) => (await (await call(`/workshop/${week}`, { tenant })).json()) as Week;
  const save = async (tenant: string, version: number, jobs: unknown[], week = WEEK) => { const r = await call(`/workshop/${week}`, { method: 'PUT', tenant, body: { version, jobs } }); return { status: r.status, body: (await r.json()) as Week }; };

  it('starts empty, with every open request waiting', async () => {
    const id = await add('plan-a', 'v1', 'Brakes');
    expect(await read('plan-a')).toMatchObject({ week: WEEK, version: 0, jobs: [], waiting: [{ id }] });
  });
  it('saves a whole week in one step, and a planned request is scheduled and no longer waits', async () => {
    const [one, two] = [await add('plan-b', 'v1', 'Brakes'), await add('plan-b', 'v2', 'Tires')];
    const saved = await save('plan-b', 0, [{ requestId: one, bay: 1, start: 0, length: 2 }, { requestId: two, bay: 1, start: 2, length: 4 }]);
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ version: 1, waiting: [], jobs: [{ request: { id: one, status: 'scheduled' }, bay: 1, start: 0, length: 2 }, { request: { id: two } }] });
    // Taken off again, it waits once more.
    const less = await save('plan-b', 1, [{ requestId: two, bay: 3, start: 0, length: 1 }]);
    expect(less.body).toMatchObject({ version: 2, waiting: [{ id: one, status: 'requested' }], jobs: [{ request: { id: two }, bay: 3 }] });
  });
  it('tells the second of two people who changed the same week, and keeps the first one\'s work', async () => {
    const id = await add('plan-c', 'v1', 'Brakes');
    const answers = await Promise.all([1, 2, 3].map((bay) => save('plan-c', 0, [{ requestId: id, bay, start: 0, length: 1 }])));
    expect(answers.filter((a) => a.status === 200)).toHaveLength(1);
    const late = answers.filter((a) => a.status === 409);
    expect(late).toHaveLength(2);
    expect((await read('plan-c')).version).toBe(1);
  });
  it('checks the rules again, whatever the page let through, and changes nothing', async () => {
    const [one, two] = [await add('plan-d', 'v1', 'Brakes'), await add('plan-d', 'v2', 'Tires')];
    const bad = await save('plan-d', 0, [{ requestId: one, bay: 1, start: 0, length: 3 }, { requestId: two, bay: 1, start: 1, length: 1 }]);
    expect(bad.status).toBe(422);
    expect(bad.body.problems).toEqual([{ field: two, message: 'Bay 1 already has a job at that time.' }]);
    const theirs = await add('plan-other', 'v9', 'Not yours');
    expect((await save('plan-d', 0, [{ requestId: theirs, bay: 1, start: 0, length: 1 }])).status).toBe(422);
    expect((await read('plan-d')).version).toBe(0);
    expect((await save('plan-d', 0, [], '2027-01-05')).status).toBe(400);
  });
  it('does not plan one request in two weeks', async () => {
    const id = await add('plan-e', 'v1', 'Brakes');
    await save('plan-e', 0, [{ requestId: id, bay: 1, start: 0, length: 1 }]);
    expect((await save('plan-e', 0, [{ requestId: id, bay: 1, start: 0, length: 1 }], '2027-01-11')).status).toBe(422);
  });
  it('plans one job from a plain form, and says what is wrong field by field', async () => {
    const id = await add('plan-f', 'v1', 'Brakes');
    const plan = async (body: unknown) => { const r = await call('/workshop/jobs', { method: 'POST', tenant: 'plan-f', body }); return { status: r.status, body: await r.json() as { job?: unknown; problems?: { field: string }[] } }; };
    expect((await plan({})).body.problems!.map((p) => p.field)).toEqual(['requestId', 'day', 'bay', 'length']);
    expect(await plan({ requestId: id, day: '2027-01-05', half: 'afternoon', bay: 2, length: 3 })).toMatchObject({ status: 200, body: { job: { bay: 2, start: 3, length: 3 } } });
    expect((await read('plan-f')).jobs).toHaveLength(1);
    const other = await add('plan-f', 'v2', 'Tires');
    expect((await plan({ requestId: other, day: '2027-01-05', half: 'afternoon', bay: 2, length: 1 })).body.problems).toEqual([{ field: 'bay', message: 'Bay 2 already has a job at that time.' }]);
  });
  it('is for whoever manages upkeep', async () => {
    const driver = 'upkeep:read,upkeep:request';
    expect((await call(`/workshop/${WEEK}`, { permissions: driver })).status).toBe(403);
    expect((await call(`/workshop/${WEEK}`, { method: 'PUT', permissions: driver, body: { version: 0, jobs: [] } })).status).toBe(403);
    expect((await call('/workshop/jobs', { method: 'POST', permissions: driver, body: {} })).status).toBe(403);
  });
});

describe('the contract in contracts/upkeep.openapi.json', () => {
  const contract = JSON.parse(readFileSync('contracts/upkeep.openapi.json', 'utf8')) as OpenApi;

  it('lists exactly the routes the service has', async () => {
    const { app } = await import('./server.js');
    expect(compareRoutes(app, contract)).toEqual([]);
  });

  it('describes every answer the service gives, field by field', async () => {
    const key = `contract-${Date.now()}`;
    const first = { method: 'POST', tenant: 'contract-test', key, body: { vehicleId: 'v1', title: 'Contract check' } };
    const cases: [string, string, string, number, Record<string, unknown>?][] = [
      ['GET', '/health', '/health', 200],
      ['POST', '/requests', '/requests', 201, first],
      ['POST', '/requests', '/requests', 409, { ...first, body: { vehicleId: 'v1', title: 'Another thing' } }],
      ['POST', '/requests', '/requests', 422, { method: 'POST', tenant: 'contract-test', body: { vehicleId: '', title: 'x' } }],
      ['POST', '/requests', '/requests', 201, { method: 'POST', tenant: 'contract-test', body: { vehicleId: 'v1', title: 'A booking', booking: true, preferredDay: weekday(9) } }],
      ['GET', '/requests?first=5', '/requests', 200, { tenant: 'contract-test' }],
      ['GET', '/requests/stats', '/requests/stats', 200, { tenant: 'contract-test' }],
      ['GET', '/recalls?make=FORD&model=F-150&year=2013&first=3', '/recalls', 200],
      ['GET', '/requests/by-vehicle?ids=v1,v2&first=5', '/requests/by-vehicle', 200, { tenant: 'contract-test' }],
      ['POST', '/recalls/by-car', '/recalls/by-car', 200, { method: 'POST', body: { cars: [{ make: 'FORD', model: 'F-150', year: 2013 }], first: 3 } }],
      ['POST', '/recalls/by-car', '/recalls/by-car', 400, { method: 'POST', body: {} }],
      ['GET', '/requests', '/requests', 403, { tenant: 'contract-test', permissions: '' }],
      ['GET', '/workshop/2027-01-04', '/workshop/{week}', 200, { tenant: 'contract-test' }],
      ['GET', '/workshop/nope', '/workshop/{week}', 400, { tenant: 'contract-test' }],
      ['PUT', '/workshop/2027-01-04', '/workshop/{week}', 200, { method: 'PUT', tenant: 'contract-test', body: { version: 0, jobs: [] } }],
      ['PUT', '/workshop/2027-01-04', '/workshop/{week}', 409, { method: 'PUT', tenant: 'contract-test', body: { version: 0, jobs: [] } }],
      ['PUT', '/workshop/2027-01-04', '/workshop/{week}', 422, { method: 'PUT', tenant: 'contract-test', body: { version: 1, jobs: [{ requestId: 'x', bay: 1, start: 0, length: 1 }] } }],
      ['POST', '/workshop/jobs', '/workshop/jobs', 422, { method: 'POST', tenant: 'contract-test', body: {} }],
    ];
    const wrong: string[] = [];
    for (const [method, url, template, status, init] of cases) {
      const response = await call(url, { method, ...init } as never);
      expect(response.status, `${method} ${url}`).toBe(status);
      wrong.push(...checkAnswer(contract, method, template, status, await response.json()));
    }
    expect(wrong).toEqual([]);
  });
});

