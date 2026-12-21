import { describe, expect, it } from 'vitest';
import { componentTable, specFor } from '@garage/screen-schema';
import { createBusy, createStore, initialState, isVisible, resolveProps, runActions, sanitize, type AppActions } from './index.js';

const layout = { root: 'a', elements: { a: { type: 'Stack', props: {}, children: ['b', 'c'] }, b: { type: 'Future', props: {}, fallback: { type: 'Text', props: { text: 'old' } } }, c: { type: 'Nope', props: {} } } };

describe('renderer', () => {
  it('draws a fallback for a component this app lacks, and leaves out one with none', () => {
    const safe = sanitize(layout as never, (t) => ['Stack', 'Text'].includes(t));
    expect(safe.elements.b?.type).toBe('Text');
    expect(safe.elements.a?.children).toEqual(['b']);
    expect(safe.elements.c).toBeUndefined();
  });
  it('draws the fallback the server keeps on a team component, when this app was built without it', () => {
    const sent = specFor({ root: 'a', elements: { a: { type: 'vehicles.VinCard', props: { vin: 'X' } } } }, '1.1.0', componentTable(), () => true);
    const safe = sanitize(sent as never, (t) => t !== 'vehicles.VinCard');
    expect(safe.elements.a).toMatchObject({ type: 'Text', props: { text: "Update the app to see this vehicle's card." } });
    expect(safe.issues).toEqual([]);
  });
  it('stops loops', () => {
    const loop = { root: 'a', elements: { a: { type: 'Stack', props: {}, children: ['b'] }, b: { type: 'Stack', props: {}, children: ['a'] } } };
    expect(sanitize(loop as never, () => true).elements.b?.children).toEqual([]);
  });
  it('starts from the form the server filled in, and follows what a person types', () => {
    const form = { name: 'x' };
    const store = createStore(initialState({ layout: { root: 'a', elements: {}, state: { form } } }));
    store.set('/form/name', 'y');
    expect(resolveProps({ text: { $state: '/form/name' }, plain: 'Van' }, store.get())).toEqual({ text: 'y', plain: 'Van' });
    expect(form.name).toBe('x');
  });
  it('keeps what the server says could not be loaded, on the element it belongs to', () => {
    const safe = sanitize({ root: 'a', elements: { a: { type: 'DataList', props: { rows: null, primary: 'n' }, unavailable: { rows: 'UNAVAILABLE' } } } }, () => true);
    expect(safe.elements.a?.unavailable).toEqual({ rows: 'UNAVAILABLE' });
  });
  it('shows by one path', () => {
    const state = { a: 1, e: [] };
    expect(isVisible({ $state: '/a' }, state)).toBe(true);
    expect(isVisible({ $state: '/e', empty: true }, state)).toBe(true);
    expect(isVisible({ $state: '/a', eq: 2 }, state)).toBe(false);
  });
  it('sends the form once per key, shows problems under their fields, and moves on when it worked', async () => {
    const store = createStore(initialState({ layout: { root: 'a', elements: {}, state: { form: { code: 'abc' } } } }));
    const calls: string[] = [];
    let ok = false;
    const app: AppActions = {
      navigate: (screen) => void calls.push(`go ${screen}`), setParams: () => {}, refresh: () => {}, toast: (m) => void calls.push(`toast ${m}`),
      submit: async (name, input, key) => { calls.push(`${name} ${JSON.stringify(input)} ${key.length > 10}`); return ok ? { ok: true, fieldProblems: [], refresh: false, navigate: { screen: 'sample.list' }, message: 'Saved' } : { ok: false, fieldProblems: [{ field: 'code', message: 'Too short' }], refresh: false }; },
    };
    await runActions({ action: 'submit', params: { name: 'add' } }, store, app);
    expect((store.get().errors as Record<string, string>).code).toBe('Too short');
    ok = true;
    await runActions({ action: 'submit', params: { name: 'add' } }, store, app);
    expect(calls).toEqual(['add {"code":"abc"} true', 'add {"code":"abc"} true', 'toast Saved', 'go sample.list']);
  });
  it('shows skeletons only for a slow call, and tells at once when calls start', async () => {
    const shown: boolean[] = [];
    const running: boolean[] = [];
    const busy = createBusy((b) => shown.push(b), (r) => running.push(r));
    await busy.track(Promise.resolve(1));
    expect(shown).toEqual([]);
    expect(running).toEqual([true, false]);
    await busy.track(new Promise((r) => setTimeout(r, 220)));
    expect(shown).toEqual([true]);
  });
});
