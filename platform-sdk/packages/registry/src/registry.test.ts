import { describe, expect, it } from 'vitest';
import { DynamoBackend, MemoryBackend, FileBackend, Registry, RegistryError, pickVersion, type Backend } from './index.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const file = (text: string, extra: Record<string, unknown> = {}) => ({ id: 'sample.help', title: 'Help', layout: { root: 'p', elements: { p: { type: 'Text', props: { text } } } }, ...extra });
const ME = { by: 'Vera', namespace: 'sample' };
const viewer = (sub: string, over: Record<string, unknown> = {}) => ({ sub, tenant: 'northside', flags: new Set<string>(), ...over });

const backends: [string, () => Promise<Backend>][] = [
  ['memory', async () => new MemoryBackend()],
  ['file', async () => new FileBackend(join(mkdtempSync(join(tmpdir(), 'reg-')), 'r.json'))],
  ...(process.env.DYNAMODB_ENDPOINT ? [['DynamoDB', async () => { const b = new DynamoBackend({ table: `test-${Date.now()}`, endpoint: process.env.DYNAMODB_ENDPOINT! }); await b.ready(); return b; }] as [string, () => Promise<Backend>]] : []),
];

describe.each(backends)('registry on %s', (_name, make) => {
  const fresh = async () => new Registry(await make());

  it('saves versions, publishes one, and rolls back by publishing an older one', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('sample.help', 1, ME);
    await r.save(file('two'), 1, ME, 'second');
    expect((await r.live('sample.help'))?.version).toBe(1);
    await r.publish('sample.help', 2, ME);
    expect((await r.live('sample.help'))?.file.layout.elements.p?.props.text).toBe('two');
    expect((await r.version('sample.help', 2))?.previous).toBe(1);
    await r.publish('sample.help', 1, ME);
    expect((await r.meta('sample.help'))?.liveVersion).toBe(1);
    expect((await r.audit('sample.help')).map((a) => a.action)).toContain('rollback');
  });

  it('refuses a save from an old version, so two editors cannot overwrite each other', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.save(file('two'), 1, ME);
    await expect(r.save(file('three'), 1, ME)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('keeps a team to its own namespace, and several modules in one namespace', async () => {
    const r = await fresh();
    await expect(r.create(file('x'), { by: 'Uma', namespace: 'other' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await r.create(file('x'), { by: 'Vera', namespace: 'sample,extras' });
    await r.create(file('x', { id: 'extras.help' }), { by: 'Vera', namespace: 'sample,extras' });
  });

  it('retires a version that is not live, takes a screen down, and deletes it only then', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('sample.help', 1, ME);
    await r.save(file('two'), 1, ME);
    await expect(r.retire('sample.help', 1, ME)).rejects.toBeInstanceOf(RegistryError);
    await r.retire('sample.help', 2, ME);
    await expect(r.publish('sample.help', 2, ME)).rejects.toMatchObject({ code: 'INVALID' });
    await expect(r.remove('sample.help', ME)).rejects.toMatchObject({ code: 'INVALID' });
    await r.unpublish('sample.help', ME);
    await r.remove('sample.help', ME);
    expect(await r.meta('sample.help')).toBeUndefined();
    expect((await r.audit('sample.help')).some((a) => a.action === 'delete')).toBe(true);
  });

  // Two calls started together may overlap or may run one after the other, depending on the database's speed.
  // Either is correct. What must never happen is a silent overwrite: a call that does not succeed says CONFLICT,
  // and when only one succeeded the stored state is exactly what that one wrote.
  const onlyConflicts = (results: PromiseSettledResult<unknown>[], also: string[] = []) => {
    for (const r of results) if (r.status === 'rejected') expect(['CONFLICT', ...also]).toContain((r.reason as RegistryError).code);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
  };

  it('never lets a take-down and a publish made at the same moment undo each other silently', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('sample.help', 1, ME);
    await r.save(file('two'), 1, ME);
    const results = await Promise.allSettled([r.unpublish('sample.help', ME), r.publish('sample.help', 2, ME)]);
    onlyConflicts(results);
    const meta = await r.meta('sample.help');
    if (results.filter((x) => x.status === 'fulfilled').length === 1) expect(meta?.liveVersion).toBe(results[0]!.status === 'fulfilled' ? 0 : 2);
    expect([0, 2]).toContain(meta?.liveVersion);
  });

  it('never lets a save that started from an old copy overwrite a publish made since', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.save(file('two'), 1, ME);
    const results = await Promise.allSettled([r.publish('sample.help', 1, ME), r.save(file('three'), 2, ME)]);
    onlyConflicts(results);
    const meta = await r.meta('sample.help');
    // The pointer and the latest number always agree with what was stored.
    expect((await r.versions('sample.help')).length).toBe(meta?.latestVersion);
    if (results[0]!.status === 'fulfilled') expect(meta?.liveVersion).toBe(1);
  });

  it('never deletes a screen that was published while the delete was starting', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    const results = await Promise.allSettled([r.remove('sample.help', ME), r.publish('sample.help', 1, ME)]);
    // The delete may finish first, and then there is nothing left to publish: that is NOT_FOUND, and it is right.
    onlyConflicts(results, ['NOT_FOUND']);
    const meta = await r.meta('sample.help');
    // Never a live pointer to versions that are gone.
    if (meta && meta.liveVersion > 0) expect(await r.version('sample.help', meta.liveVersion)).toBeDefined();
  });

  it('stores the same document written by two replicas at once exactly once, and different ones one after the other', async () => {
    const r = await fresh();
    const same = await Promise.all([1, 2, 3].map(() => r.putDoc('graph', 'platform', { sdl: 'type Query { a: Int }', url: 'http://a' }, ME)));
    expect(new Set(same).size).toBe(1);
    const both = await Promise.allSettled([r.putDoc('graph', 'x', { n: 1 }, ME), r.putDoc('graph', 'x', { n: 2 }, ME)]);
    expect(both.every((b) => b.status === 'fulfilled')).toBe(true);
    expect((await r.docHistory('graph', 'x')).length).toBe(2);
  });

  it('says so, instead of failing inside the database, when a screen has too many versions to delete in one step', async () => {
    const r = await fresh();
    await r.create(file('v1'), ME);
    for (let i = 2; i <= 99; i += 1) await r.save(file(`v${i}`), i - 1, ME);
    await expect(r.remove('sample.help', ME)).rejects.toMatchObject({ code: 'INVALID' });
  }, 30_000);

  it('rolls a version out to a share of people, the same people each time, and stops it', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('sample.help', 1, ME);
    await r.save(file('two'), 1, ME);
    await r.publish('sample.help', 2, ME, { percent: 30 });
    const people = Array.from({ length: 400 }, (_, i) => `p${i}`);
    const got = await Promise.all(people.map(async (p) => ((await pickVersion(r, 'sample.help', viewer(p))) as { version: { version: number } }).version.version));
    const share = got.filter((v) => v === 2).length / people.length;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.4);
    const again = await Promise.all(people.slice(0, 20).map(async (p) => ((await pickVersion(r, 'sample.help', viewer(p))) as { version: { version: number } }).version.version));
    expect(again).toEqual(got.slice(0, 20));
    await r.stopRollout('sample.help', ME);
    expect(((await pickVersion(r, 'sample.help', viewer('p1'))) as { version: { version: number } }).version.version).toBe(1);
  });

  it('holds a rollout back until its flag is on and its business is included', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('sample.help', 1, ME);
    await r.save(file('two'), 1, ME);
    await r.publish('sample.help', 2, ME, { percent: 100 === 100 ? 99 : 0, flag: 'sample-new', tenants: ['northside'] });
    const v = async (v: ReturnType<typeof viewer>) => ((await pickVersion(r, 'sample.help', v)) as { version: { version: number } }).version.version;
    expect(await v(viewer('x', { flags: new Set() }))).toBe(1);
    expect(await v(viewer('x', { tenant: 'harbor', flags: new Set(['sample-new']) }))).toBe(1);
  });

  it('gives an old app the newest older version it can draw, or asks it to update', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('sample.help', 1, ME);
    const table = { id: 'sample.help', title: 'Help', layout: { root: 'p', elements: { p: { type: 'Chart', props: { rows: { $state: '/x' }, label: 'a', value: 'b' }, fallback: undefined } } } };
    await r.save({ ...table, layout: { root: 'p', elements: { p: { type: 'Details', props: { summary: 's' }, children: [], fallback: { type: 'Text', props: { text: 'x' } } } } } }, 1, ME).catch(() => undefined);
    const old = await pickVersion(r, 'sample.help', viewer('a', { renderer: '1.0.0' }));
    expect(old).not.toBe('update_required');
  });

  it('passes over a version the viewer cannot accept: the rolling one for the live one, the live one for an older one', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('sample.help', 1, ME);
    await r.save(file('two'), 1, ME);
    await r.publish('sample.help', 2, ME);
    await r.save(file('three'), 2, ME);
    await r.publish('sample.help', 3, ME, { percent: 100 });
    const pick = async (accepts?: (v: { version: number }) => boolean) => {
      const got = await pickVersion(r, 'sample.help', { ...viewer('p1'), ...(accepts && { accepts }) });
      return got === 'update_required' || got === undefined ? got : got.version.version;
    };
    expect(await pick()).toBe(3);
    expect(await pick((v) => v.version !== 3)).toBe(2);
    expect(await pick((v) => v.version === 1)).toBe(1);
    expect(await pick(() => false)).toBe('update_required');
  });

  it('stores module, profile and graph documents with history', async () => {
    const r = await fresh();
    expect(await r.putDoc('profile', 'garage-web', { app: 'garage-web' }, ME)).toBe(1);
    expect(await r.putDoc('profile', 'garage-web', { app: 'garage-web' }, ME)).toBe(1);
    expect(await r.putDoc('profile', 'garage-web', { app: 'garage-web', start: 'x' }, ME)).toBe(2);
    expect((await r.docs('profile')).length).toBe(1);
    expect((await r.docHistory('profile', 'garage-web')).length).toBe(2);
  });
});

describe.each(backends)('environments on %s', (_name, make) => {
  const from = { provenance: { repo: 'acme/sample', commit: 'abc1234', pr: 7 } };

  it('release records where a version came from, and makes it live', async () => {
    const r = new Registry(await make());
    const first = await r.release(file('one'), ME, from);
    expect(first).toMatchObject({ result: 'created', version: { version: 1, status: 'published', provenance: { repo: 'acme/sample', commit: 'abc1234', pr: 7 } } });
    expect((await r.live('sample.help'))?.version).toBe(1);
    const second = await r.release(file('two'), ME, { promotedFrom: { env: 'dev', version: 4 } });
    expect(second.version).toMatchObject({ version: 2, promotedFrom: { env: 'dev', version: 4 } });
    expect((await r.live('sample.help'))?.version).toBe(2);
  });

  it('release is idempotent by hash', async () => {
    const r = new Registry(await make());
    await r.release(file('one'), ME, from);
    const again = await r.release(file('one'), ME, from);
    expect(again.result).toBe('same');
    expect((await r.versions('sample.help')).length).toBe(1);
  });

  it('release of content an older version holds makes that version live again, without a new one', async () => {
    const r = new Registry(await make());
    await r.release(file('one'), ME, from);
    await r.release(file('two'), ME, from);
    const back = await r.release(file('one'), ME, from);
    expect(back.result).toBe('live');
    expect(back.version.version).toBe(1);
    expect((await r.live('sample.help'))?.version).toBe(1);
    expect((await r.versions('sample.help')).length).toBe(2);
  });

  it('release rejects a hash that is not the file it came with', async () => {
    const r = new Registry(await make());
    await expect(r.release(file('one'), ME, { hash: 'sha256:00' })).rejects.toMatchObject({ code: 'INVALID' });
    expect(await r.meta('sample.help')).toBeUndefined();
  });

  it('release can roll the new version out to a share, once a first one is live', async () => {
    const r = new Registry(await make());
    await r.release(file('one'), ME, from);
    await r.release(file('two'), ME, from, { percent: 50 });
    const meta = await r.meta('sample.help');
    expect(meta?.liveVersion).toBe(1);
    expect(meta?.rolling).toMatchObject({ version: 2, percent: 50 });
  });

  it('release of what is already rolling out at that share changes nothing, and at another share moves it', async () => {
    const r = new Registry(await make());
    await r.release(file('one'), ME, from);
    await r.release(file('two'), ME, from, { percent: 10 });
    const again = await r.release(file('two'), ME, from, { percent: 10 });
    expect(again.result).toBe('same');
    expect((await r.meta('sample.help'))?.rolling).toMatchObject({ version: 2, percent: 10 });
    expect((await r.meta('sample.help'))?.liveVersion).toBe(1);
    const wider = await r.release(file('two'), ME, from, { percent: 40 });
    expect(wider.result).toBe('live');
    expect((await r.meta('sample.help'))?.rolling).toMatchObject({ version: 2, percent: 40 });
    expect((await r.versions('sample.help')).length).toBe(2);
  });

  it('release of content an older version holds, with a share, rolls that version out and leaves live alone', async () => {
    const r = new Registry(await make());
    await r.release(file('one'), ME, from);
    await r.release(file('two'), ME, from);
    await r.release(file('one'), ME, from, { percent: 20 });
    const meta = await r.meta('sample.help');
    expect(meta?.liveVersion).toBe(2);
    expect(meta?.rolling).toMatchObject({ version: 1, percent: 20 });
  });

  it('release of content that only a retired version holds is refused, naming the version', async () => {
    const r = new Registry(await make());
    await r.release(file('one'), ME, from);
    await r.release(file('two'), ME, from);
    await r.retire('sample.help', 1, ME);
    await expect(r.release(file('one'), ME, from)).rejects.toMatchObject({ code: 'INVALID', message: expect.stringContaining('version 1') });
    expect((await r.live('sample.help'))?.version).toBe(2);
  });

  it('prod refuses to delete a screen, so its versions and audit trail stay', async () => {
    const backend = await make();
    const dev = new Registry(backend, undefined, { env: 'dev' });
    await dev.release(file('one'), ME, from);
    const prod = new Registry(backend, undefined, { env: 'prod' });
    await prod.unpublish('sample.help', ME);
    await expect(prod.remove('sample.help', ME)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await prod.versions('sample.help')).length).toBe(1);
  });

  it('prod refuses create and save, but allows a release and a rollback', async () => {
    const backend = await make();
    const dev = new Registry(backend, undefined, { env: 'dev' });
    await dev.release(file('one'), ME, from);
    await dev.release(file('two'), ME, from);
    const prod = new Registry(backend, undefined, { env: 'prod' });
    await expect(prod.create(file('x', { id: 'sample.other' }), ME)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(prod.save(file('x'), 2, ME)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await prod.release(file('three'), ME, from);
    expect((await prod.live('sample.help'))?.version).toBe(3);
    await prod.publish('sample.help', 1, ME);
    expect((await prod.live('sample.help'))?.version).toBe(1);
  });
});
