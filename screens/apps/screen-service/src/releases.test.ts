import { buildSchema } from 'graphql';
import { describe, expect, it } from 'vitest';
import { hashOf, MemoryBackend, previewBackend, Registry } from '@garage/registry';
import { liveScreens, mayDropSpace, release, rollback } from './releases.js';

const file = (text: string, extra: Record<string, unknown> = {}) => ({ id: 'sample.help', title: 'Help', layout: { root: 'p', elements: { p: { type: 'Text', props: { text } } } }, ...extra });
const ME = { by: 'Vera', namespace: 'sample' };
const from = { repo: 'acme/sample', commit: 'abc1234' };
const graph = buildSchema('type Query { hello: String }');
const fresh = () => new Registry(new MemoryBackend(), () => ({ graph }));

describe('releases', () => {
  it('promote is idempotent by hash', async () => {
    const r = fresh();
    const f = file('one');
    const first = await release(r, { file: f, hash: hashOf(f), promotedFrom: { env: 'dev', version: 3 } }, ME);
    expect(first).toMatchObject({ result: 'created', key: 'sample.help', version: 1, hash: hashOf(f) });
    const again = await release(r, { file: f, hash: hashOf(f), promotedFrom: { env: 'dev', version: 3 } }, ME);
    expect(again.result).toBe('same');
    expect((await r.versions('sample.help')).length).toBe(1);
  });

  it('release checks the graph first', async () => {
    const r = fresh();
    await expect(release(r, { file: file('x', { query: 'query { missing }' }) }, ME)).rejects.toMatchObject({ code: 'INVALID', problems: expect.arrayContaining([expect.stringContaining('missing')]) });
    expect(await r.meta('sample.help')).toBeUndefined();
  });

  it('release asks for the right shape of provenance, share and promotion', async () => {
    const r = fresh();
    await expect(release(r, { file: file('x'), provenance: { repo: 'nope', commit: 'abc1234' } }, ME)).rejects.toMatchObject({ code: 'INVALID' });
    await expect(release(r, { file: file('x'), provenance: { repo: 'a/b', commit: 'zzzz' } }, ME)).rejects.toMatchObject({ code: 'INVALID' });
    await expect(release(r, { file: file('x'), percent: 0 }, ME)).rejects.toMatchObject({ code: 'INVALID' });
    await expect(release(r, { file: file('x'), percent: 100 }, ME)).rejects.toMatchObject({ code: 'INVALID' });
    await expect(release(r, { file: file('x'), promotedFrom: { env: 'moon', version: 1 } }, ME)).rejects.toMatchObject({ code: 'INVALID' });
    await expect(release(r, null, ME)).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('module owner only', async () => {
    await expect(release(fresh(), { file: file('x') }, { by: 'Uma', namespace: 'upkeep' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('rollback goes to the previous live', async () => {
    const r = fresh();
    await release(r, { file: file('one'), provenance: from }, ME);
    await release(r, { file: file('two'), provenance: from }, ME);
    const meta = await rollback(r, 'sample.help', undefined, ME);
    expect(meta.liveVersion).toBe(1);
    expect((await r.audit('sample.help')).map((a) => a.action)).toContain('rollback');
    expect((await rollback(r, 'sample.help', 2, ME)).liveVersion).toBe(2);
  });

  it('rollback refuses a retired version, a missing one and a screen with nothing earlier', async () => {
    const r = fresh();
    await release(r, { file: file('one') }, ME);
    await expect(rollback(r, 'sample.help', undefined, ME)).rejects.toMatchObject({ code: 'INVALID', message: expect.stringContaining('nothing earlier') });
    await release(r, { file: file('two') }, ME);
    await r.retire('sample.help', 1, ME);
    await expect(rollback(r, 'sample.help', 1, ME)).rejects.toMatchObject({ code: 'INVALID', message: expect.stringContaining('version 1') });
    await expect(rollback(r, 'sample.help', 9, ME)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(rollback(r, 'sample.nothing', undefined, ME)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('lists what is live, for one module or all', async () => {
    const r = fresh();
    await release(r, { file: file('one') }, ME);
    await release(r, { file: file('x', { id: 'sample.more' }) }, ME);
    const f2 = file('two');
    await release(r, { file: f2 }, ME);
    const live = await liveScreens(r);
    expect(live).toEqual([{ key: 'sample.help', version: 2, hash: hashOf(f2) }, { key: 'sample.more', version: 1, hash: hashOf(file('x', { id: 'sample.more' })) }]);
    expect(await liveScreens(r, 'other')).toEqual([]);
    expect((await liveScreens(r, 'sample')).length).toBe(2);
  });
});

describe('who may close a preview space', () => {
  const inSpace = async (id: string) => {
    const space = new Registry(previewBackend(new MemoryBackend(), 'demo-space'));
    await space.release(file('x', { id }), { by: 'Vera', namespace: '*' });
    return space;
  };
  it('the team whose screens are in it, and the platform team', async () => {
    const space = await inSpace('sample.help');
    expect(await mayDropSpace(space, 'sample')).toBe(true);
    expect(await mayDropSpace(space, '*')).toBe(true);
  });
  it('not another team', async () => {
    expect(await mayDropSpace(await inSpace('sample.help'), 'upkeep')).toBe(false);
    expect(await mayDropSpace(await inSpace('sample.help'), undefined)).toBe(false);
  });
  it('anyone who may publish, when it is empty', async () => {
    expect(await mayDropSpace(new Registry(previewBackend(new MemoryBackend(), 'empty-space')), 'upkeep')).toBe(true);
  });
});

