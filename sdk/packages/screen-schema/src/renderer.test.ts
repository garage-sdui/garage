import { describe, expect, it } from 'vitest';
import { compareVersions, RENDERER_VERSION, SUPPORTED_RENDERERS } from './renderer.js';
import { componentTable } from './components.js';
import { canonicalType } from '@garage/contracts';
import { hasFromList, minRendererFor, missingEssential, ScreenElement, specFor } from './screen.js';

// Web, mobile and the screens release on their own, so an app that has not been updated yet still asks for
// screens. The rule is: the renderer of today and the one before it are both supported, and a screen is only
// shown to an app that can draw it (the registry picks the newest version the app's renderer supports).
describe('which renderers are supported', () => {
  it('includes the renderer of today', () => {
    expect(SUPPORTED_RENDERERS).toContain(RENDERER_VERSION);
  });

  it('includes the renderer before it, so an app one release behind keeps working', () => {
    expect(SUPPORTED_RENDERERS.length).toBeGreaterThanOrEqual(2);
    const sorted = [...SUPPORTED_RENDERERS].sort(compareVersions);
    expect(sorted.at(-1)).toBe(RENDERER_VERSION);
    expect(compareVersions(sorted.at(-2)!, RENDERER_VERSION)).toBeLessThan(0);
  });

  it('is listed oldest first, with no repeats', () => {
    expect([...SUPPORTED_RENDERERS]).toEqual([...SUPPORTED_RENDERERS].sort(compareVersions));
    expect(new Set(SUPPORTED_RENDERERS).size).toBe(SUPPORTED_RENDERERS.length);
  });

  it('compares versions as numbers, not as text', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.1.0', '1.1.0')).toBe(0);
  });

  it('sends a newer component with a fallback to every supported app, each drawing what it knows', () => {
    // A component newer than the oldest supported renderer either has a fallback (shown here) or raises the
    // version an app needs, and the registry gives an older app an older version of the screen (registry tests).
    const table = componentTable();
    const oldest = SUPPORTED_RENDERERS[0];
    const newer = Object.entries(table).filter(([, c]) => compareVersions(c.since, oldest) > 0 && c.fallback);
    expect(newer.length, 'a newer component with a fallback, to test with').toBeGreaterThan(0);
    const elements = Object.fromEntries(newer.map(([type, c]) => [type, { type, props: {}, fallback: c.fallback }]));
    const layout = { root: newer[0]![0], elements } as never;
    // With their fallbacks, these elements need nothing newer than the oldest supported renderer.
    expect(minRendererFor(layout, table)).toBe(oldest);
    const everything = hasFromList(Object.keys(table).map((type) => canonicalType(type)));
    for (const renderer of SUPPORTED_RENDERERS) {
      const drawn = specFor(layout, renderer, table, everything) as { elements: Record<string, { type: string }> };
      for (const [id, element] of Object.entries(drawn.elements)) {
        expect(compareVersions(table[element.type]!.since, renderer), `${id} on renderer ${renderer}`).toBeLessThanOrEqual(0);
      }
      // The newest app draws the components themselves, not their fallbacks.
      if (renderer === RENDERER_VERSION) expect(Object.values(drawn.elements).map((e) => e.type).sort()).toEqual(newer.map(([t]) => t).sort());
    }
  });
});

// Every app says which components it contains, and what it names decides.
describe('the component list an app sends', () => {
  const table = componentTable();
  type Out = { elements: Record<string, { type: string; props: Record<string, unknown>; fallback?: { type: string } }> };
  const layout = { root: 'a', elements: { a: { type: 'Details', props: { summary: 'More' }, children: ['b'] }, b: { type: 'vehicles.VinCard', props: { vin: 'X' } } } } as never;
  const drawn = (renderer: string, has: ReturnType<typeof hasFromList>) => (specFor(layout, renderer, table, has) as Out).elements;

  it('list decides when sent', () => {
    const out = drawn('1.1.0', hasFromList(['core.Card.v1', 'core.Text.v1']));
    expect(out.a!.type).toBe('Card');
    expect(out.b!.type).toBe('Text');
    const all = drawn('1.1.0', hasFromList(['core.Details.v1', 'core.Text.v1', 'vehicles.VinCard.v1']));
    expect(all.a!.type).toBe('Details');
    expect(all.b!.type).toBe('vehicles.VinCard');
    expect(all.b!.fallback?.type).toBe('Text');
  });

  it('a core component missing from the list falls back even for a new renderer', () => {
    expect(drawn('9.9.9', hasFromList(['core.Card.v1', 'core.Text.v1'])).a!.type).toBe('Card');
  });

  it('any spelling of a component name is the same component', () => {
    const spelled = { root: 'b', elements: { b: { type: 'vehicles.VinCard.v1', props: { vin: 'X' } } } } as never;
    const out = specFor(spelled, '1.1.0', table, hasFromList(['core.Text.v1', 'vehicles.VinCard.v1'])) as Out;
    expect(out.elements.b!.type).toBe('vehicles.VinCard.v1');
    const without = specFor(spelled, '1.1.0', table, hasFromList(['core.Text.v1'])) as Out;
    expect(without.elements.b!.type).toBe('Text');
  });
});

// A fallback keeps a page drawable, but for some elements a stand-in is worse than no page: a price, a consent
// box, a pay button. The screen marks those `essential`, and then the app must draw the element itself.
describe('essential elements', () => {
  const table = componentTable();
  const page = (essential: boolean) =>
    ({ root: 'a', elements: { a: { type: 'Stack', props: {}, children: ['b'] }, b: { type: 'vehicles.VinCard', props: { vin: 'X' }, ...(essential && { essential: true }) } } }) as never;
  const all = hasFromList(['core.Stack.v1', 'core.Text.v1', 'vehicles.VinCard.v1']);
  const noCard = hasFromList(['core.Stack.v1', 'core.Text.v1']);

  it('is a field a screen element may carry, and only true or false', () => {
    expect(ScreenElement.safeParse({ type: 'Text', props: {}, essential: true }).success).toBe(true);
    expect(ScreenElement.safeParse({ type: 'Text', props: {}, essential: 'yes' }).success).toBe(false);
  });

  it('names no element when the app has every essential component', () => {
    expect(missingEssential(page(true), '1.1.0', table, all)).toEqual([]);
  });

  it('names the essential element an app lacks, though its fallback would draw', () => {
    expect(missingEssential(page(true), '1.1.0', table, noCard)).toEqual(['b']);
    expect(missingEssential(page(true), '1.0.0', table, all)).toEqual(['b']);
  });

  it('ignores an element that is not essential', () => {
    expect(missingEssential(page(false), '1.1.0', table, noCard)).toEqual([]);
  });

  it('counts an unknown component as missing', () => {
    const unknown = { root: 'a', elements: { a: { type: 'nowhere.Thing', props: {}, essential: true } } } as never;
    expect(missingEssential(unknown, '1.1.0', table, all)).toEqual(['a']);
  });

  it('needs the renderer that draws the element itself, not the one that draws its fallback', () => {
    const withFallback = minRendererFor(page(false), table);
    expect(minRendererFor(page(true), table)).toBe('1.1.0');
    expect(compareVersions(minRendererFor(page(true), table), withFallback)).toBeGreaterThan(0);
  });
});
