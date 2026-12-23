import { buildSchema } from 'graphql';
import { describe, expect, it } from 'vitest';
import { checkScreenFile } from './check.js';
import { componentTable, propProblems } from './components.js';
import { finishLayout } from './finish.js';
import { minRendererFor, specFor } from './screen.js';

const graph = buildSchema('type Place { id: ID! label: String! lat: Float! lng: Float! } type Query { hello: String near(lat: Float!, lng: Float!): [Place!] } type Mutation { keep(input: String): Boolean }');
const field = (name: string, props = {}) => ({ type: 'TextField', props: { name, label: name, value: { $bindState: `/form/${name}` }, ...props } });
const map = { type: 'MapPicker', props: { label: 'Map', value: { $bindState: '/form/placeId' }, lookup: 'near', rows: '/near', start: { lat: 1, lng: 2 }, fill: { label: { $bindState: '/form/place' } } } };
const page = (over: Record<string, unknown> = {}, elements: Record<string, unknown> = {}) => ({
  id: 'sample.steps', title: 'Steps',
  lookups: { near: { query: 'query ($lat: Float!, $lng: Float!) { near(lat: $lat, lng: $lng) { id label lat lng } }' } },
  actions: { keep: { mutation: 'mutation { keep }' } },
  layout: {
    root: 's', state: { form: { place: '' } },
    elements: {
      s: { type: 'Steps', props: { draft: 'keep' }, children: ['one', 'two'], on: { submit: { action: 'submit', params: { name: 'keep' } } } },
      one: { type: 'Step', props: { title: 'Where?', name: 'Place' }, children: ['m', 'p'] },
      m: map, p: field('place', { required: 'Say where.' }),
      two: { type: 'Step', props: { title: 'Right?', name: 'Check' }, children: ['r'] },
      r: { type: 'Review', props: { fields: [{ name: 'place' }] } },
      ...elements,
    },
  }, ...over,
});

describe('steps, maps, sums and lookups in a screen file', () => {
  it('passes when everything it names is there', () => {
    expect(checkScreenFile(page(), { graph })).toEqual([]);
  });
  it('checks a lookup against the graph, and that it only reads', () => {
    const with_ = (query: string) => checkScreenFile(page({ lookups: { near: { query } } }), { graph }).join('\n');
    expect(with_('query { nope }')).toMatch(/lookups\.near: .*nope/);
    expect(with_('mutation { keep }')).toMatch(/lookups\.near: must be a query/);
  });
  it('says when a map, the steps or a review names something that is not there', () => {
    expect(checkScreenFile(page({ lookups: {} }), { graph }).join()).toMatch(/elements\.m.*lookup "near" is not in lookups/);
    expect(checkScreenFile(page({}, { s: { type: 'Steps', props: { draft: 'gone' }, children: ['one', 'two'] } }), { graph }).join()).toMatch(/action "gone" is not in actions/);
    expect(checkScreenFile(page({}, { r: { type: 'Review', props: { fields: [{ name: 'nowhere' }] } } }), { graph }).join()).toMatch(/no field is named "nowhere"/);
  });
  it('checks where the first values of a form come from', () => {
    const start = (path: string) => checkScreenFile({ ...page(), layout: { ...page().layout, state: { form: { place: { $state: path } } } } }, { graph }).join();
    expect(start('/draft/place')).toMatch(/\/draft\/place is not returned by the query/);
    expect(start('/now/today')).toBe('');
  });
  it('allows only a fixed set of sums', () => {
    const sum = (props: object) => propProblems('Calculated', { label: 'Total', values: [{ $state: '/form/a' }, 2], ...props });
    expect(sum({ op: 'multiply', format: 'money' })).toEqual([]);
    expect(sum({ op: 'eval' })).not.toEqual([]);
    expect(sum({ op: 'add', values: ['a + b'] })).not.toEqual([]);
  });
  it('gives an older app one long form instead of steps', () => {
    const layout = page().layout as never;
    expect(minRendererFor(layout)).toBe('1.0.0');
    const old = specFor(layout as { elements: never }, '1.1.0', componentTable(), () => true) as unknown as { elements: Record<string, { type: string; children?: string[] }> };
    expect(old.elements.s).toMatchObject({ type: 'Form', children: ['one', 'two'] });
    expect(old.elements.one!.type).toBe('Card');
    expect(old.elements.m!.type).toBe('Text');
  });
});

describe('the first values of a form', () => {
  const start = (form: unknown, data = {}) => finishLayout({ root: 'a', elements: { a: { type: 'Stack', props: {} } }, state: { form } } as never, { data, params: { id: 'v2' }, me: {}, problems: [], locale: 'en-US', timeZone: 'America/Chicago', now: new Date('2026-12-24T03:00:00Z') }).layout.state;
  it('take what was saved, or else something of their own', () => {
    const form = { grade: { $state: '/draft/grade', or: 'regular' }, day: { $state: '/draft/day', or: { $state: '/now/today' } }, full: { $state: '/draft/full', or: true } };
    expect(start(form)).toEqual({ form: { grade: 'regular', day: '2026-12-23', full: true } });
    expect(start(form, { draft: { grade: 'diesel', day: '2026-12-01', full: false } })).toEqual({ form: { grade: 'diesel', day: '2026-12-01', full: false } });
  });
});
