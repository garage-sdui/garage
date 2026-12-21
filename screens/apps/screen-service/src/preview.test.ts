import { describe, expect, it } from 'vitest';
import { MemoryBackend, previewBackend, Registry } from '@garage/registry';
import { pickScreenVersion } from './build.js';

const file = (text: string, id = 'sample.help') => ({ id, title: 'Help', layout: { root: 'p', elements: { p: { type: 'Text', props: { text } } } } });
const ME = { by: 'Vera', namespace: 'sample' };
const viewer = { sub: 'u1', tenant: 'northside', renderer: '1.1.0', flags: new Set<string>() };
const textOf = (picked: Awaited<ReturnType<typeof pickScreenVersion>>) => (picked && picked !== 'update_required' ? picked.version.file.layout.elements.p?.props.text : picked);

async function world(env: 'dev' | 'prod' | 'local' = 'dev') {
  const base = new MemoryBackend();
  const main = new Registry(base);
  await main.release(file('main'), ME);
  await main.release(file('only in main', 'sample.other'), ME);
  const previews = (space: string) => new Registry(previewBackend(base, space));
  await previews('demo-help').release(file('preview'), ME);
  return { deps: { registry: main, env, previewRegistry: previews }, base };
}

describe('which screen version a request gets', () => {
  it('space screen wins', async () => {
    const { deps } = await world();
    expect(textOf(await pickScreenVersion(deps, 'sample.help', viewer, 'demo-help'))).toBe('preview');
  });

  it('unchanged screens come from the environment', async () => {
    const { deps } = await world();
    expect(textOf(await pickScreenVersion(deps, 'sample.other', viewer, 'demo-help'))).toBe('only in main');
  });

  it('no space means the environment', async () => {
    const { deps } = await world();
    expect(textOf(await pickScreenVersion(deps, 'sample.help', viewer, undefined))).toBe('main');
  });

  it('prod ignores a preview space', async () => {
    const { deps } = await world('prod');
    expect(textOf(await pickScreenVersion(deps, 'sample.help', viewer, 'demo-help'))).toBe('main');
  });

  it('unknown or malformed space falls back silently', async () => {
    const { deps } = await world();
    expect(textOf(await pickScreenVersion(deps, 'sample.help', viewer, 'no-such-space'))).toBe('main');
    expect(textOf(await pickScreenVersion(deps, 'sample.help', viewer, '../../etc'))).toBe('main');
    expect(textOf(await pickScreenVersion(deps, 'sample.help', viewer, 'PR 1'))).toBe('main');
  });

  it('a screen nowhere is nothing', async () => {
    const { deps } = await world();
    expect(await pickScreenVersion(deps, 'sample.missing', viewer, 'demo-help')).toBeUndefined();
  });
});
