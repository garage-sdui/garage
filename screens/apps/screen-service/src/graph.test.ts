import { describe, expect, it } from 'vitest';
import { createRemoteGraph } from './graph.js';

const sdl = (field: string) => `type Query { ${field}: String }`;
function registry(initial: string) {
  const state = { sdl: initial, version: 'platform@1', calls: [] as string[], down: false };
  const fetcher = (async (url: string) => {
    state.calls.push(String(url).replace('http://graph', ''));
    if (state.down) throw new Error('connection refused');
    if (String(url).endsWith('/graph-version')) return new Response(JSON.stringify({ ok: true, version: state.version }));
    return new Response(state.sdl);
  }) as unknown as typeof fetch;
  return { state, fetcher };
}

describe('the graph read from the subgraph registry', () => {
  it('builds the schema the registry publishes', async () => {
    const { fetcher } = registry(sdl('me'));
    const graph = createRemoteGraph('http://graph', { fetcher, maxAgeMs: 0 });
    const composed = await graph.current();
    expect(composed.ok).toBe(true);
    expect(composed.schema?.getQueryType()?.getFields()['me']).toBeDefined();
  });

  it('fetches the schema again only when the version changed', async () => {
    const { state, fetcher } = registry(sdl('me'));
    const graph = createRemoteGraph('http://graph', { fetcher, maxAgeMs: 0 });
    await graph.current();
    await graph.current();
    expect(state.calls.filter((c) => c.endsWith('public.graphql'))).toHaveLength(1);
    state.sdl = sdl('who');
    state.version = 'platform@2';
    expect((await graph.current()).schema?.getQueryType()?.getFields()['who']).toBeDefined();
  });

  it('sees a schema published a moment ago, with no waiting', async () => {
    const { state, fetcher } = registry(sdl('me'));
    const graph = createRemoteGraph('http://graph', { fetcher });
    await graph.current();
    state.sdl = sdl('later');
    state.version = 'platform@2';
    expect((await graph.current()).schema?.getQueryType()?.getFields()['later']).toBeDefined();
  });

  it('keeps the last schema when the registry cannot be reached', async () => {
    const { state, fetcher } = registry(sdl('me'));
    const graph = createRemoteGraph('http://graph', { fetcher, maxAgeMs: 0 });
    await graph.current();
    state.down = true;
    const composed = await graph.current();
    expect(composed.ok).toBe(true);
    expect(composed.schema?.getQueryType()?.getFields()['me']).toBeDefined();
  });

  it('says so, with no schema, when it has never reached the registry', async () => {
    const { state, fetcher } = registry(sdl('me'));
    state.down = true;
    const composed = await createRemoteGraph('http://graph', { fetcher }).current();
    expect(composed.ok).toBe(false);
    expect(composed.schema).toBeUndefined();
    expect(composed.errors[0]).toContain('refused');
  });
});
