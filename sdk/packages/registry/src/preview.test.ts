import { describe, expect, it } from 'vitest';
import { DynamoBackend, dropPreview, MemoryBackend, PREVIEW_SPACE, previewBackend, Registry, type Backend } from './index.js';

const backends: [string, () => Promise<Backend>][] = [
  ['memory', async () => new MemoryBackend()],
  ...(process.env.DYNAMODB_ENDPOINT ? [['DynamoDB', async () => { const b = new DynamoBackend({ table: `preview-${Date.now()}`, endpoint: process.env.DYNAMODB_ENDPOINT! }); await b.ready(); return b; }] as [string, () => Promise<Backend>]] : []),
];

const file = (text: string, extra: Record<string, unknown> = {}) => ({ id: 'sample.help', title: 'Help', layout: { root: 'p', elements: { p: { type: 'Text', props: { text } } } }, ...extra });
const ME = { by: 'Vera', namespace: 'sample' };

describe('preview spaces', () => {
  it('bad space names throw', () => {
    const base = new MemoryBackend();
    for (const bad of ['PR-1', '../x', 'a', 'pr-', 'off', 'pr-1234567', 'has space', '']) expect(() => previewBackend(base, bad), bad).toThrow(/space/);
    for (const good of ['pr-1', 'pr-123456', 'new-help', 'abc']) expect(PREVIEW_SPACE.test(good), good).toBe(true);
  });

  it('writes stay inside the space', async () => {
    const base = new MemoryBackend();
    const main = new Registry(base);
    await main.release(file('main'), ME);
    const space = new Registry(previewBackend(base, 'demo-help'));
    await space.release(file('preview'), ME);
    expect((await space.live('sample.help'))?.file.layout.elements.p?.props.text).toBe('preview');
    expect((await main.live('sample.help'))?.file.layout.elements.p?.props.text).toBe('main');
    expect((await main.versions('sample.help')).length).toBe(1);
    expect((await base.partitions('PREVIEW#demo-help#')).length).toBeGreaterThan(0);
  });

  it('the space starts empty and holds only what it was given', async () => {
    const base = new MemoryBackend();
    await new Registry(base).release(file('main'), ME);
    const space = new Registry(previewBackend(base, 'demo-help'));
    expect(await space.live('sample.help')).toBeUndefined();
    expect(await space.list()).toEqual([]);
  });

  it('expiresAt is set seven days ahead', async () => {
    const base = new MemoryBackend();
    const before = Math.floor(Date.now() / 1000);
    await new Registry(previewBackend(base, 'demo-help')).release(file('one'), ME);
    const parts = await base.partitions('PREVIEW#demo-help#');
    expect(parts.length).toBeGreaterThan(0);
    for (const pk of parts) {
      for (const item of await base.query(pk, '')) {
        const days = (Number(item.expiresAt) - before) / 86400;
        expect(days, `${item.pk} ${item.sk}`).toBeGreaterThan(6.99);
        expect(days).toBeLessThan(7.01);
      }
    }
  });

  it('an expired item is not read, even before the database has deleted it', async () => {
    const base = new MemoryBackend();
    const space = previewBackend(base, 'demo-help', 2 / 86_400);
    await new Registry(space).release(file('gone'), ME);
    await new Promise((r) => setTimeout(r, 3300));
    expect(await new Registry(space).live('sample.help')).toBeUndefined();
    expect(await new Registry(space).list()).toEqual([]);
  });
});

describe.each(backends)('closing a space on %s', (_name, make) => {
  it('drop removes only that space', async () => {
    const base = await make();
    await new Registry(base).release(file('main'), ME);
    await new Registry(previewBackend(base, 'one-space')).release(file('a'), ME);
    await new Registry(previewBackend(base, 'two-space')).release(file('b'), ME);
    expect(await dropPreview(base, 'one-space')).toBeGreaterThan(0);
    expect(await base.partitions('PREVIEW#one-space#')).toEqual([]);
    expect((await base.partitions('PREVIEW#two-space#')).length).toBeGreaterThan(0);
    expect((await new Registry(base).live('sample.help'))?.version).toBe(1);
    expect(await dropPreview(base, 'one-space')).toBe(0);
  });
});
