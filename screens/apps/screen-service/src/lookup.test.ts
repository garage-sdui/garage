import { MemoryBackend, Registry } from '@garage/registry';
import { buildSchema } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runAction, runLookup, sent } from './actions.js';
import type { Deps, Who } from './build.js';

const ME = { by: 'Vera', namespace: 'sample' };
const graph = buildSchema('type Query { near(lat: Float!): [String!] } type Mutation { keep(input: String): String }');
const page = {
  id: 'sample.map', title: 'Map', permission: 'sample:see',
  lookups: { near: { query: 'query ($lat: Float!) { near(lat: $lat) }' }, secret: { query: 'query ($lat: Float!) { near(lat: $lat) }', permission: 'sample:admin' } },
  actions: { keep: { mutation: 'mutation ($input: String) { keep(input: $input) }', pick: ['miles'], as: { miles: 'text' as const }, then: { refresh: false } } },
  layout: { root: 'p', elements: { p: { type: 'Text', props: { text: 'x' } } } },
};
const who = (permissions = ['sample:see']) => ({ principal: { sub: 'u', tenant: 't', role: 'driver', permissions }, token: 'T', requestId: 'r' }) as unknown as Who;
const client = { app: 'garage-web', platform: 'web', rendererVersion: '1.2.0', components: [] };

async function setup(answer: unknown) {
  const registry = new Registry(new MemoryBackend(), () => ({ graph }));
  await registry.putDoc('profile', 'garage-web', { app: 'garage-web', start: 'sample.map', modules: [{ id: 'sample', enabled: true }] }, ME);
  await registry.release(page, ME);
  const fetched = vi.fn(async (_url: string, _init: { body: string }) => new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetched);
  const deps = { registry, gatewayUrl: 'http://gateway', flags: { forRequest: () => async () => true } } as unknown as Deps;
  return { deps, asked: () => fetched.mock.calls.map((c) => JSON.parse(c[1].body) as { query: string; variables: unknown }) };
}
afterEach(() => vi.unstubAllGlobals());
const near = { screen: 'sample.map', version: 1, lookup: 'near', input: { lat: 3 } };

describe('a lookup', () => {
  it('asks the question stored in the page, with the values the app sent', async () => {
    const { deps, asked } = await setup({ data: { near: ['a'] } });
    expect(await runLookup(deps, near, who(), client)).toEqual({ data: { near: ['a'] } });
    expect(asked()).toEqual([{ query: page.lookups.near.query, variables: { lat: 3 } }]);
  });
  it('is refused for a name that is not there, a version that is not, or a person who may not', async () => {
    const { deps, asked } = await setup({ data: {} });
    await expect(runLookup(deps, { ...near, lookup: 'other' }, who(), client)).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });
    await expect(runLookup(deps, { ...near, version: 9 }, who(), client)).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });
    await expect(runLookup(deps, near, who([]), client)).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });
    await expect(runLookup(deps, { ...near, lookup: 'secret' }, who(), client)).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });
    expect(asked()).toEqual([]);
  });
  it('is no answer when part of it failed', async () => {
    const { deps } = await setup({ data: { near: null }, errors: [{ message: 'down' }] });
    await expect(runLookup(deps, near, who(), client)).rejects.toMatchObject({ extensions: { code: 'UNAVAILABLE' } });
  });
});

describe('what an action sends', () => {
  const keep = { screen: 'sample.map', version: 1, action: 'keep', input: { miles: 12, step: 2, empty: '' }, key: 'k' };
  it('is only the fields it picks, as the kind it says', async () => {
    const { deps, asked } = await setup({ data: { keep: 'ok' } });
    expect((await runAction(deps, keep, who(), client)).ok).toBe(true);
    expect(asked()[0]!.variables).toEqual({ input: { miles: '12' } });
    expect(sent({ pick: ['a', 'b', 'c'], as: { a: 'number' } }, { a: '1.5', b: '', c: false, d: 1 })).toEqual({ a: 1.5, c: false });
    expect(sent({}, { a: '', d: 1 })).toEqual({ a: '', d: 1 });
  });
  it('is not done when the answer is empty beside an error', async () => {
    const { deps } = await setup({ data: { keep: null }, errors: [{ message: 'down' }] });
    expect((await runAction(deps, keep, who(), client)).ok).toBe(false);
  });
});
