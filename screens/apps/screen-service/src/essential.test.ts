import { describe, expect, it } from 'vitest';
import { MemoryBackend, Registry } from '@garage/registry';
import { buildScreen, type Deps } from './build.js';

const ME = { by: 'Vera', namespace: 'vehicles' };
const PERSON = { sub: 'u1', tenant: 'northside', role: 'staff', permissions: [] as string[], name: 'Uma' };
const who = { principal: PERSON as never, token: 't', requestId: 'r1' };
const WEB = { app: 'garage-web', platform: 'web', rendererVersion: '1.1.0', components: [] as string[] };
const WITH_CARD = ['core.Stack.v1', 'core.Text.v1', 'vehicles.VinCard.v1'];
const WITHOUT_CARD = ['core.Stack.v1', 'core.Text.v1'];

const screen = (essential: boolean, variant?: string) => ({
  id: 'vehicles.detail',
  ...(variant && { variant }),
  title: 'Vehicle',
  layout: { root: 'a', elements: { a: { type: 'Stack', props: {}, children: ['b'] }, b: { type: 'vehicles.VinCard', props: { vin: 'X' }, ...(essential && { essential: true }) } } },
});

async function world(files: ReturnType<typeof screen>[]) {
  const registry = new Registry(new MemoryBackend());
  await registry.putDoc('module', 'vehicles', { id: 'vehicles', owner: 'team-vehicles', screens: ['vehicles.detail'], nav: [], subgraph: 'vehicles', repo: 'acme/vehicles', screensDir: 'screens', flags: [] }, ME);
  await registry.putDoc('profile', 'garage-web', { app: 'garage-web', start: 'vehicles.detail', modules: [{ id: 'vehicles', enabled: true }] }, ME);
  for (const file of files) await registry.release(file, ME);
  return { registry, flags: { forRequest: () => async () => false }, graphs: {} } as unknown as Deps;
}
const typeOf = async (deps: Deps, components: string[]) => {
  const built = await buildScreen(deps, 'vehicles.detail', {}, who, { ...WEB, components });
  return { type: built.layout.elements.b?.type, variant: built.variant };
};

describe('a screen with an essential element', () => {
  it('is served as written to an app that has the component', async () => {
    expect(await typeOf(await world([screen(true)]), WITH_CARD)).toEqual({ type: 'vehicles.VinCard', variant: null });
  });

  it('is not served to an app that lacks the component, though a fallback exists', async () => {
    await expect(typeOf(await world([screen(true)]), WITHOUT_CARD)).rejects.toMatchObject({ extensions: { code: 'UPDATE_REQUIRED' } });
  });

  it('still shows the fallback when the element is not essential', async () => {
    expect((await typeOf(await world([screen(false)]), WITHOUT_CARD)).type).toBe('Text');
  });

  it('is skipped for the default screen when only this person\'s role variant needs the missing component', async () => {
    const deps = await world([screen(true, 'staff'), screen(false)]);
    expect(await typeOf(deps, WITHOUT_CARD)).toEqual({ type: 'Text', variant: null });
    expect((await typeOf(deps, WITH_CARD)).variant).toBe('staff');
  });

  it('is not held back by an essential element this person may not see', async () => {
    const hidden = screen(true);
    (hidden.layout.elements.b as Record<string, unknown>).requires = 'vehicles:admin';
    expect((await typeOf(await world([hidden]), WITHOUT_CARD)).type).toBeUndefined();
  });

  it('keeps serving the live version to an app that cannot draw the version being rolled out', async () => {
    const deps = await world([screen(false)]);
    await deps.registry.release({ ...screen(true), title: 'Vehicle, new' }, ME, {}, { percent: 100 });
    const lacking = await buildScreen(deps, 'vehicles.detail', {}, who, { ...WEB, components: WITHOUT_CARD });
    expect(lacking.version).toBe(1);
    expect(lacking.layout.elements.b?.type).toBe('Text');
    const having = await buildScreen(deps, 'vehicles.detail', {}, who, { ...WEB, components: WITH_CARD });
    expect(having.version).toBe(2);
  });

  it('gives an app that lacks the component the newest older version that does not need it, and else asks it to update', async () => {
    const deps = await world([screen(false)]);
    await deps.registry.release({ ...screen(true), title: 'Vehicle, new' }, ME);
    expect((await buildScreen(deps, 'vehicles.detail', {}, who, { ...WEB, components: WITHOUT_CARD })).version).toBe(1);
    const onlyEssential = await world([screen(true)]);
    await expect(buildScreen(onlyEssential, 'vehicles.detail', {}, who, { ...WEB, components: WITHOUT_CARD })).rejects.toMatchObject({ extensions: { code: 'UPDATE_REQUIRED' } });
  });
});
