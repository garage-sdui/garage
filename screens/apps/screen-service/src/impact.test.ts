import { describe, expect, it } from 'vitest';
import { MemoryBackend, Registry } from '@garage/registry';
import { SAMPLE_SDL } from '@garage/sample';
import { screensBrokenBy } from './impact.js';

const publicSdl = (sdl: string) => sdl.replace(/^extend schema.*\n/, '').replace(/ @key\([^)]*\)/g, '');

async function registryWithLiveScreen() {
  const registry = new Registry(new MemoryBackend());
  const file = { id: 'sample.list', title: 'Items', query: '{ items(first: 5) { rows { id name } } }', layout: { root: 'p', elements: { p: { type: 'Text', props: { text: 'hi' } } } } };
  await registry.create(file as never, { by: 'test', namespace: '*' });
  await registry.publish('sample.list', 1, { by: 'test', namespace: '*' });
  return registry;
}

describe('which screens a schema would break', () => {
  it('finds none when the schema still has everything a live screen asks for', async () => {
    expect(await screensBrokenBy(await registryWithLiveScreen(), publicSdl(SAMPLE_SDL))).toEqual([]);
  });

  it('names the screen, its version and the field when a live screen would break', async () => {
    const without = publicSdl(SAMPLE_SDL).replace('items(first: Int!, after: String): ItemPage!', 'itemCount: Int');
    const problems = await screensBrokenBy(await registryWithLiveScreen(), without);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]).toMatch(/version 1, query: .*items/);
  });
});
