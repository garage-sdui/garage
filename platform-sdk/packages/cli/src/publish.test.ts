import { describe, expect, it } from 'vitest';
import { publishAll, type Call } from './publish.js';

const screen = (id: string) => ({ file: `screens/${id}.json`, body: { id } });
const module = { file: 'module.json', body: { id: 'sample' } };

/** A stand-in platform that records every call and answers what `reply` says. */
function platform(reply: (method: string, path: string) => { ok: boolean; json?: Record<string, unknown> } | undefined = () => undefined) {
  const calls: string[] = [];
  const bodies: unknown[] = [];
  const call: Call = async (method, path, body, base) => {
    calls.push(`${method} ${base}${path}`);
    bodies.push(body);
    const out = reply(method, path) ?? { ok: true, json: { result: 'created', version: 1 } };
    return { ok: out.ok, status: out.ok ? 200 : 422, json: out.json ?? {} };
  };
  return { call, calls, bodies };
}
const run = (p: ReturnType<typeof platform>, over: Partial<Parameters<typeof publishAll>[0]> = {}) =>
  publishAll({ call: p.call, graphUrl: 'http://graph', screensUrl: 'http://screens', graph: { name: 'sample', sdl: 'type Query { a: Int }', url: 'http://sub' }, modules: [module], screens: [screen('sample.a'), screen('sample.b')], ...over });

describe('publish', () => {
  it('sends the schema, then the module files, then releases every screen', async () => {
    const p = platform();
    const out = await run(p);
    expect(p.calls).toEqual(['PUT http://graph/graph/sample', 'PUT http://screens/modules/sample', 'POST http://screens/releases', 'POST http://screens/releases']);
    expect(out.failed).toBe(false);
    expect(out.lines).toContain('✓ screens/sample.a.json: live as version 1');
  });

  it('records where the release came from, when that is known', async () => {
    const p = platform();
    await run(p, { provenance: { repo: 'acme/sample', commit: 'abc' } });
    expect(p.bodies.at(-1)).toEqual({ file: { id: 'sample.b' }, provenance: { repo: 'acme/sample', commit: 'abc' } });
  });

  it('says a screen is unchanged when the platform already has it', async () => {
    const out = await run(platform((m, path) => (path === '/releases' ? { ok: true, json: { result: 'same', version: 3 } } : undefined)));
    expect(out.lines).toContain('· screens/sample.a.json: unchanged (version 3)');
  });

  it('writes nothing more when the schema is refused', async () => {
    const p = platform((m, path) => (path.startsWith('/graph') ? { ok: false, json: { message: 'no', problems: ['field removed'] } } : undefined));
    const out = await run(p);
    expect(p.calls).toEqual(['PUT http://graph/graph/sample']);
    expect(out.failed).toBe(true);
    expect(out.errors.join('\n')).toContain('field removed');
  });

  it('releases the other screens when one is refused, and fails', async () => {
    let n = 0;
    const out = await run(platform((m, path) => (path === '/releases' && ++n === 1 ? { ok: false, json: { message: 'bad' } } : undefined)));
    expect(out.lines).toContain('✓ screens/sample.b.json: live as version 1');
    expect(out.errors.join('\n')).toContain('screens/sample.a.json: bad');
    expect(out.failed).toBe(true);
  });

  it('skips the schema for a repo that has none', async () => {
    const p = platform();
    await run(p, { graph: undefined });
    expect(p.calls[0]).toBe('PUT http://screens/modules/sample');
  });
});
