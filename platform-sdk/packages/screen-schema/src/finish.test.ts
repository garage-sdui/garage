import { describe, expect, it } from 'vitest';
import { finishLayout, type FinishInput } from './finish.js';

const input = (over: Partial<FinishInput> = {}): FinishInput => ({ data: {}, params: {}, me: {}, problems: [], locale: 'en-US', timeZone: 'UTC', ...over });
type Out = { root: string; elements: Record<string, { type: string; props: Record<string, unknown>; children?: string[]; visible?: unknown; on?: unknown; unavailable?: Record<string, string>; fallback?: { props: unknown } }>; state?: Record<string, unknown> };
const finish = (elements: Record<string, unknown>, over: Partial<FinishInput> = {}, state?: Record<string, unknown>) => {
  const out = finishLayout({ root: Object.keys(elements)[0]!, elements, ...(state && { state }) } as never, input(over));
  return { ...out, layout: out.layout as unknown as Out };
};
const stack = (...children: string[]) => ({ type: 'Stack', props: {}, children });

describe('a screen with its values filled in', () => {
  it('puts data, params and the person into the props that read them', () => {
    const { layout } = finish(
      { p: stack('h', 'l'), h: { type: 'Heading', props: { text: { $state: '/vehicle/name' }, subtitle: { $state: '/me/name' } } }, l: { type: 'Link', props: { label: 'Open', screen: 'a.b', params: { id: { $state: '/params/id' } } } } },
      { data: { vehicle: { name: 'F-150' } }, params: { id: 'v1' }, me: { name: 'Dana' } },
    );
    expect(layout.elements.h!.props).toEqual({ text: 'F-150', subtitle: 'Dana' });
    expect(layout.elements.l!.props.params).toEqual({ id: 'v1' });
  });

  it('leaves what a person types to the app', () => {
    const { layout } = finish({
      f: { type: 'Form', props: {}, children: ['x', 't'], on: { submit: { action: 'setParams', params: { params: { search: { $state: '/form/search' }, id: { $state: '/params/id' } } } } } },
      x: { type: 'TextField', props: { name: 'search', label: 'Search', value: { $bindState: '/form/search' } }, visible: { $state: '/form/kind', eq: 'a' } },
      t: { type: 'Text', props: { text: { $state: '/errors/search' } } },
    }, { params: { id: '7' } });
    expect(layout.elements.x!.props.value).toEqual({ $bindState: '/form/search' });
    expect(layout.elements.x!.visible).toEqual({ $state: '/form/kind', eq: 'a' });
    expect(layout.elements.t!.props.text).toEqual({ $state: '/errors/search' });
    expect(layout.elements.f!.on).toEqual({ submit: { action: 'setParams', params: { params: { search: { $state: '/form/search' }, id: '7' } } } });
  });

  it('starts a form from the data, and sends no other state', () => {
    const { layout } = finish({ p: { type: 'Text', props: { text: { $state: '/greeting' } } } }, { data: { vehicle: { version: 3 } }, params: { id: 'v1' } },
      { greeting: 'Hi', form: { id: { $state: '/params/id' }, expectedVersion: { $state: '/vehicle/version' }, name: '' } });
    expect(layout.state).toEqual({ form: { id: 'v1', expectedVersion: 3, name: '' } });
    expect(layout.elements.p!.props.text).toBe('Hi');
  });

  it('keeps any other state a field writes to', () => {
    const { layout } = finish({ p: stack('x', 't'), x: { type: 'TextField', props: { name: 'n', label: 'N', value: { $bindState: '/draft/n' } } }, t: { type: 'Text', props: { text: { $state: '/draft/n' } } } }, {}, { draft: { n: 'a' } });
    expect(layout.state).toEqual({ draft: { n: 'a' } });
    expect(layout.elements.t!.props.text).toEqual({ $state: '/draft/n' });
  });

  it('decides what shows, and sends nothing of what does not', () => {
    const { layout } = finish({
      p: stack('yes', 'no'),
      yes: { type: 'Text', props: { text: 'has driver' }, visible: { $state: '/vehicle/driver', empty: false } },
      no: { type: 'Card', props: {}, children: ['inner'], visible: { $state: '/vehicle/driver', empty: true } },
      inner: { type: 'Text', props: { text: 'secret' } },
    }, { data: { vehicle: { driver: { id: 'd1' } } } });
    expect(layout.elements.p!.children).toEqual(['yes']);
    expect(layout.elements.yes!.visible).toBeUndefined();
    expect(JSON.stringify(layout)).not.toContain('secret');
  });

  it('fills the fallback of a team component too', () => {
    const { layout } = finish({ v: { type: 'vehicles.VinCard', props: { vin: { $state: '/vehicle/vin' } }, fallback: { type: 'Text', props: { text: { $state: '/vehicle/vin' } } } } }, { data: { vehicle: { vin: 'ABC' } } });
    expect(layout.elements.v!.props.vin).toBe('ABC');
    expect(layout.elements.v!.fallback!.props).toEqual({ text: 'ABC' });
  });

  it('does not read a binding out of data', () => {
    const { layout } = finish({ v: { type: 'vehicles.VinCard', props: { vin: { $state: '/x' } } } }, { data: { x: { $state: '/me/name' } }, me: { name: 'Dana' } });
    expect(JSON.stringify(layout)).not.toContain('Dana');
  });
});

describe('formatting on the server', () => {
  it('shows a Stat by its format, for the locale and time zone', () => {
    const { layout } = finish({ p: stack('a', 'b', 'c', 'd'), a: { type: 'Stat', props: { label: 'Odometer', value: { $state: '/o' }, format: 'distance' } }, b: { type: 'core.Stat.v1', props: { label: 'Cost', value: { $state: '/c' }, format: 'money' } }, c: { type: 'Stat', props: { label: 'None', value: { $state: '/none' }, format: 'money' } }, d: { type: 'Stat', props: { label: 'Typed', value: { $state: '/form/n' }, format: 'number' } } }, { data: { o: 42000, c: 1.5, none: null } });
    expect(layout.elements.a!.props).toEqual({ label: 'Odometer', value: '42,000 mi' });
    expect(layout.elements.b!.props.value).toBe('$1.50');
    expect(layout.elements.c!.props.value).toBeNull();
    expect(layout.elements.d!.props).toEqual({ label: 'Typed', value: { $state: '/form/n' }, format: 'number' });
    expect(finish({ a: { type: 'Stat', props: { label: 'O', value: 1234.5, format: 'number' } } }, { locale: 'de-DE' }).layout.elements.a!.props.value).toBe('1.234,5');
  });

  it('uses the usual locale and time zone when an app sends one that is not real', () => {
    const el = { a: { type: 'Stat', props: { label: 'Day', value: '2026-01-02T03:00:00Z', format: 'date' } } };
    expect(finish(el, { locale: 'not_a_locale', timeZone: 'Mars/Base' }).layout.elements.a!.props.value).toBe('Jan 2, 2026');
  });

  it('formats the cells of a table and sends only the fields it shows', () => {
    const { layout } = finish({ t: { type: 'DataTable', props: { rows: { $state: '/rows' }, columns: [{ field: 'name', label: 'Name' }, { field: 'miles', label: 'Miles', format: 'distance' }], open: { screen: 'a.b', idField: 'code', param: 'id' } } } }, { data: { rows: [{ id: '1', code: 'c1', name: 'Van', miles: 1000, licence: 'secret' }, null] } });
    expect(layout.elements.t!.props.rows).toEqual([{ id: '1', code: 'c1', name: 'Van', miles: '1,000 mi' }]);
    expect(layout.elements.t!.props.columns).toEqual([{ field: 'name', label: 'Name' }, { field: 'miles', label: 'Miles' }]);
  });

  it('formats a list, and leaves the fields it uses raw as they are', () => {
    const { layout } = finish({ l: { type: 'DataList', props: { rows: { $state: '/rows' }, primary: 'title', secondary: { field: 'on', format: 'date' }, badge: 'status' } } }, { data: { rows: [{ id: '1', title: 'Brakes', on: '2026-01-02', status: 'in_service', extra: 1 }] } });
    expect(layout.elements.l!.props.rows).toEqual([{ id: '1', title: 'Brakes', on: 'Jan 2, 2026', status: 'in_service' }]);
    expect(layout.elements.l!.props.secondary).toEqual({ field: 'on' });
  });

  it('leaves the format to the app when the same field is also needed raw', () => {
    const { layout } = finish({ t: { type: 'DataTable', props: { rows: { $state: '/rows' }, columns: [{ field: 'n', label: 'N', format: 'number' }], open: { screen: 'a.b', idField: 'n', param: 'id' } } } }, { data: { rows: [{ n: 1000 }] } });
    expect(layout.elements.t!.props.rows).toEqual([{ n: 1000 }]);
    expect(layout.elements.t!.props.columns).toEqual([{ field: 'n', label: 'N', format: 'number' }]);
  });

  it('keeps a chart\'s numbers as numbers', () => {
    const { layout } = finish({ c: { type: 'Chart', props: { rows: { $state: '/rows' }, label: 'name', value: 'count' } } }, { data: { rows: [{ name: 'A', count: 3, other: 1 }] } });
    expect(layout.elements.c!.props.rows).toEqual([{ name: 'A', count: 3 }]);
  });
});

describe('data that could not be loaded', () => {
  const recalls = (essential = false) => ({ p: stack('n', 'r'), n: { type: 'Text', props: { text: { $state: '/vehicle/name' } } }, r: { type: 'DataList', props: { rows: { $state: '/vehicle/recalls' }, primary: 'title' }, ...(essential && { essential: true }) } });
  const down = { data: { vehicle: { name: 'F-150', recalls: null } }, problems: [{ path: '/vehicle/recalls', reason: 'UNAVAILABLE' }] };

  it('is marked on the prop that needed it, and on nothing else', () => {
    const { layout, essentialFailed } = finish(recalls(), down);
    expect(layout.elements.r!.unavailable).toEqual({ rows: 'UNAVAILABLE' });
    expect(layout.elements.n!.unavailable).toBeUndefined();
    expect(essentialFailed).toEqual([]);
  });

  it('names an essential element whose data failed', () => {
    expect(finish(recalls(true), down).essentialFailed).toEqual([{ id: 'r', reason: 'UNAVAILABLE' }]);
    expect(finish(recalls(true), { ...down, problems: [{ path: '/vehicle/recalls', reason: 'FORBIDDEN' }] }).essentialFailed).toEqual([{ id: 'r', reason: 'FORBIDDEN' }]);
  });

  it('counts a value lost because something beside it failed and took their parent with it', () => {
    const over = { data: { vehicle: null }, problems: [{ path: '/vehicle/price', reason: 'UNAVAILABLE' }] };
    expect(finish({ n: { type: 'Stat', props: { label: 'P', value: { $state: '/vehicle/name' } }, essential: true } }, over).essentialFailed).toHaveLength(1);
  });

  it('counts a list whose rows came back incomplete, but still shows it when it is not essential', () => {
    const over = { data: { vehicle: { recalls: [{ title: 'Brakes', severity: null }] } }, problems: [{ path: '/vehicle/recalls/severity', reason: 'UNAVAILABLE' }] };
    expect(finish(recalls(true), over).essentialFailed).toHaveLength(1);
    expect(finish(recalls(), over).layout.elements.r!.unavailable).toBeUndefined();
  });

  it('does not count a value that is simply empty, or a failure somewhere else', () => {
    const el = { s: { type: 'Stat', props: { label: 'Cost', value: { $state: '/vehicle/cost' } }, essential: true } };
    expect(finish(el, { data: { vehicle: { cost: null } } }).essentialFailed).toEqual([]);
    expect(finish(el, { data: { vehicle: { cost: null, recalls: null } }, problems: [{ path: '/vehicle/recalls', reason: 'UNAVAILABLE' }] }).essentialFailed).toEqual([]);
    expect(finish(el, { data: { vehicle: { cost: 1, costs_other: null } }, problems: [{ path: '/vehicle/costs_other', reason: 'UNAVAILABLE' }] }).essentialFailed).toEqual([]);
  });

  it('counts an empty value when a failure did not say where it was', () => {
    const el = { s: { type: 'Stat', props: { label: 'Cost', value: { $state: '/vehicle/cost' } }, essential: true } };
    const lost = [{ path: '/', reason: 'UNAVAILABLE' }];
    expect(finish(el, { data: { vehicle: { cost: null } }, problems: lost }).essentialFailed).toHaveLength(1);
    expect(finish(el, { data: { vehicle: { cost: 5 } }, problems: lost }).essentialFailed).toEqual([]);
  });

  it('does not count an essential element that is not shown', () => {
    const elements = { p: stack('r'), r: { type: 'DataList', props: { rows: { $state: '/vehicle/recalls' }, primary: 'title' }, essential: true, visible: { $state: '/vehicle/name', eq: 'other' } } };
    expect(finish(elements, down).essentialFailed).toEqual([]);
  });

  it('counts data read deeper in a prop', () => {
    const el = { l: { type: 'Link', props: { label: 'Pay', screen: 'a.b', params: { price: { $state: '/price' } } }, essential: true } };
    expect(finish(el, { data: { price: null }, problems: [{ path: '/price', reason: 'UNAVAILABLE' }] }).essentialFailed).toHaveLength(1);
  });
});
