import { buildSchema } from 'graphql';
import { describe, expect, it } from 'vitest';
import { MemoryBackend, Registry } from '@garage/registry';
import { publishEdit } from './edits.js';

const file = (text: string, extra: Record<string, unknown> = {}) => ({ id: 'sample.help', title: 'Help', layout: { root: 'p', elements: { p: { type: 'Text', props: { text } } } }, ...extra });
const ME = { by: 'Vera', namespace: 'sample' };
const fresh = () => new Registry(new MemoryBackend(), () => ({ graph: buildSchema('type Query { hello: String }') }));
const KEY = 'sample.help';

describe('publishing an edit from the Studio', () => {
  it('starts a new screen as version 1, live', async () => {
    const r = fresh();
    expect(await publishEdit(r, KEY, { file: file('one'), baseVersion: 0 }, ME)).toEqual({ key: KEY, version: 1 });
    expect((await r.meta(KEY))?.liveVersion).toBe(1);
  });

  it('makes the next version live, with who and why', async () => {
    const r = fresh();
    await publishEdit(r, KEY, { file: file('one'), baseVersion: 0 }, ME);
    expect((await publishEdit(r, KEY, { file: file('two'), baseVersion: 1, note: 'Shorter' }, ME)).version).toBe(2);
    expect((await r.meta(KEY))?.liveVersion).toBe(2);
    expect(await r.version(KEY, 2)).toMatchObject({ status: 'published', note: 'Shorter', createdBy: 'Vera', source: 'studio' });
  });

  it('can go to a share of people first', async () => {
    const r = fresh();
    await publishEdit(r, KEY, { file: file('one'), baseVersion: 0 }, ME);
    await publishEdit(r, KEY, { file: file('two'), baseVersion: 1, percent: 20, tenants: ['harbor'] }, ME);
    expect(await r.meta(KEY)).toMatchObject({ liveVersion: 1, rolling: { version: 2, percent: 20, tenants: ['harbor'] } });
  });

  it('stores nothing when it is refused', async () => {
    const r = fresh();
    await expect(publishEdit(r, KEY, { file: file('one'), baseVersion: 0, percent: 50 }, ME)).rejects.toMatchObject({ code: 'INVALID' });
    expect(await r.meta(KEY)).toBeUndefined();
    await publishEdit(r, KEY, { file: file('one'), baseVersion: 0 }, ME);
    const refused: [Record<string, unknown>, string][] = [
      [{ file: file('two'), baseVersion: 1, percent: 0 }, 'INVALID'],
      [{ file: file('two') }, 'INVALID'],
      [{ file: file('two', { id: 'sample.other' }), baseVersion: 1 }, 'INVALID'],
      [{ file: file('two', { query: 'query { missing }' }), baseVersion: 1 }, 'INVALID'],
      [{ file: file('one'), baseVersion: 1 }, 'INVALID'],
      [{ file: file('two'), baseVersion: 0 }, 'CONFLICT'],
    ];
    for (const [body, code] of refused) await expect(publishEdit(r, KEY, body, ME), JSON.stringify(body)).rejects.toMatchObject({ code });
    await expect(publishEdit(r, KEY, { file: file('two'), baseVersion: 1 }, { by: 'Uma', namespace: 'upkeep' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await r.versions(KEY)).length).toBe(1);
  });

  it('lists a new screen in its module, and leaves the module alone when the screen is refused', async () => {
    const r = fresh();
    const module = { id: 'sample', owner: 'team-sample', screens: ['sample.list'], nav: [], subgraph: 'sample', repo: 'acme/sample', screensDir: 'screens', flags: [] };
    await r.putDoc('module', 'sample', module, ME);
    const listed = async () => (await r.getDoc<{ screens: string[] }>('module', 'sample'))?.body.screens;
    await expect(publishEdit(r, KEY, { file: file('one', { query: 'query { missing }' }), baseVersion: 0 }, ME)).rejects.toMatchObject({ code: 'INVALID' });
    expect(await listed()).toEqual(['sample.list']);
    await publishEdit(r, KEY, { file: file('one'), baseVersion: 0 }, ME);
    expect(await listed()).toEqual(['sample.list', KEY]);
    await publishEdit(r, KEY, { file: file('two'), baseVersion: 1 }, ME);
    expect(await listed()).toEqual(['sample.list', KEY]);
  });

  it('refuses an edit made on a version that is no longer the newest', async () => {
    const r = fresh();
    await publishEdit(r, KEY, { file: file('one'), baseVersion: 0 }, ME);
    await publishEdit(r, KEY, { file: file('two'), baseVersion: 1 }, ME);
    await expect(publishEdit(r, KEY, { file: file('three'), baseVersion: 1 }, ME)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
