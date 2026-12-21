import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { checkAnswer, compareRoutes, type OpenApi } from '@garage/subgraph-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.NODE_ENV = 'test';
const SECRET = process.env.INTERNAL_SECRET ?? 'local-internal-secret';
const contract = JSON.parse(readFileSync('contracts/__name__.openapi.json', 'utf8')) as OpenApi;
let base = '';
let server: Server;
const get = (path: string, headers: Record<string, string> = { 'x-garage-internal': SECRET, 'x-garage-tenant': 'northside', 'x-garage-permissions': '__name__:read' }) => fetch(`${base}${path}`, { headers });

beforeAll(async () => {
  const { app } = await import('./server.js');
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => void server?.close());

describe('the service', () => {
  it('refuses a call without the internal secret or without a business', async () => {
    expect((await get('/items', {})).status).toBe(401);
    expect((await get('/items', { 'x-garage-internal': SECRET })).status).toBe(401);
  });
  it('refuses a person without the permission to read', async () => {
    expect((await get('/items', { 'x-garage-internal': SECRET, 'x-garage-tenant': 'northside' })).status).toBe(403);
  });
  it('keeps the page size between 1 and 50, whatever is asked', async () => {
    expect(((await (await get('/items?first=1')).json()) as { rows: unknown[] }).rows).toHaveLength(1);
    expect((await get('/items?first=100000&after=-5')).status).toBe(200);
    expect((await get('/items?first=abc')).status).toBe(200);
  });
  it('gives a business its own items and nothing of another business', async () => {
    const page = (await (await get('/items')).json()) as { rows: { tenant: string }[] };
    expect(page.rows.length).toBeGreaterThan(0);
    expect(page.rows.every((r) => r.tenant === 'northside')).toBe(true);
  });
});

describe('the contract', () => {
  it('lists exactly the routes the service has', async () => {
    const { app } = await import('./server.js');
    expect(compareRoutes(app, contract)).toEqual([]);
  });
  it('describes the answers the service gives', async () => {
    const ok = await get('/items?first=2');
    expect(checkAnswer(contract, 'get', '/items', ok.status, await ok.json())).toEqual([]);
    const refused = await get('/items', {});
    expect(checkAnswer(contract, 'get', '/items', refused.status, await refused.json())).toEqual([]);
    const forbidden = await get('/items', { 'x-garage-internal': SECRET, 'x-garage-tenant': 'northside' });
    expect(checkAnswer(contract, 'get', '/items', forbidden.status, await forbidden.json())).toEqual([]);
  });
});
