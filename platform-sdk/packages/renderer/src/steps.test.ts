import { describe, expect, it } from 'vitest';
import { calculate, createStore, firstBadStep, keepDraft, pickedWords, problemsIn, reviewRows, runActions, stepsOf, type AppActions } from './index.js';

const field = (type: string, name: string, props = {}) => ({ type, props: { name, label: name.toUpperCase(), value: { $bindState: `/form/${name}` }, ...props } });
const elements = {
  s: { type: 'Steps', props: {}, children: ['one', 'two', 'three'] },
  one: { type: 'Step', props: { title: 'Which?', name: 'Vehicle' }, children: ['v'] },
  v: field('Select', 'vehicle', { required: 'Choose one.', options: [{ value: 'v1', label: 'Ford' }] }),
  two: { type: 'Step', props: { title: 'What?', name: 'Fill-up' }, children: ['g'] },
  g: { type: 'Grid', props: {}, children: ['miles', 'gallons', 'note'] },
  miles: field('NumberField', 'miles', { required: 'Whole miles.', min: 1, whole: true }), gallons: field('NumberField', 'gallons', { required: 'More than nothing.', min: 0.01 }), note: field('TextField', 'note'),
  three: { type: 'Step', props: { title: 'Right?', name: 'Check' }, children: [] },
} as never;
const steps = stepsOf(elements, 's');
const say = (form: object) => problemsIn(steps[1]!.fields, { form } as never);

describe('steps', () => {
  it('finds the fields of each step, however deep', () => {
    expect(steps.map((x) => [x.name, x.fields.map((f) => f.name)])).toEqual([['Vehicle', ['vehicle']], ['Fill-up', ['miles', 'gallons', 'note']], ['Check', []]]);
  });
  it('checks a step in the words of the page file', () => {
    expect(say({ miles: '', gallons: 0 })).toEqual({ miles: 'Whole miles.', gallons: 'More than nothing.' });
    expect(say({ miles: 10.5, gallons: 1 })).toEqual({ miles: 'Whole miles.' });
    expect(say({ miles: '45210', gallons: 12.4 })).toEqual({});
    expect(problemsIn(steps[0]!.fields, { form: { vehicle: 'gone' } })).toEqual({ vehicle: 'Choose one.' });
  });
  it('goes to the first step with something to correct', () => {
    expect(firstBadStep(steps, { gallons: 'x', vehicle: 'y' })).toBe(0);
    expect(firstBadStep(steps, { gallons: 'x' })).toBe(1);
    expect(firstBadStep(steps, {})).toBeUndefined();
  });
  it('lists what was entered, in words, with the step to change it on', () => {
    expect(reviewRows(elements, [{ name: 'vehicle' }, { name: 'miles', format: 'distance' }, { name: 'note' }], { form: { vehicle: 'v1', miles: 45210, note: '' } }, steps, 'en-US', 'UTC'))
      .toEqual([{ name: 'vehicle', label: 'VEHICLE', value: 'Ford', step: 0 }, { name: 'miles', label: 'MILES', value: '45,210 mi', step: 1 }, { name: 'note', label: 'NOTE', value: '—', step: 1 }]);
  });
});

describe('sums and words from a row', () => {
  it('works out only what it has numbers for', () => {
    expect(calculate('multiply', [12.4, 3.19])).toBe(39.56);
    expect(calculate('multiply', ['12.4', '3.19'])).toBe(39.56);
    expect(calculate('add', [0.1, 0.2])).toBe(0.3);
    expect(calculate('subtract', [10, 3, 2])).toBe(5);
    for (const bad of [[1, 0], [1, ''], [1, null], [1, 'x']]) expect(calculate('divide', bad)).toBeUndefined();
  });
  it('says the first thing the chosen row can answer', () => {
    const rows = [{ value: 'v1', odometer: 10, fuel: { last: null } }, { value: 'v2', odometer: 20, fuel: { last: 1500 } }];
    const say = [{ path: '/fuel/last', words: 'Last: {value} miles.', format: 'number' as const }, { path: '/odometer', words: 'Now {value}.' }];
    expect(pickedWords(rows, 'v2', say, 'en-US', 'UTC')).toBe('Last: 1,500 miles.');
    expect(pickedWords(rows, 'v1', say, 'en-US', 'UTC')).toBe('Now 10.');
    expect(pickedWords(rows, 'v9', say, 'en-US', 'UTC')).toBeUndefined();
  });
});

describe('a draft, and starting again', () => {
  const setup = (ok = true) => {
    const calls: [string, unknown, string][] = [];
    let slow = Promise.resolve();
    const app = { submit: async (name: string, input: unknown, key: string) => { if (name === 'keep') { slow = new Promise((r) => setTimeout(r, 20)); await slow; } calls.push([name, input, key]); return { ok, fieldProblems: [], refresh: false }; }, toast: () => { throw new Error('a draft says nothing'); }, navigate: () => undefined, setParams: () => undefined, refresh: () => undefined } as AppActions;
    return { app, calls, store: createStore({ form: { a: 1 }, __key: 'k1' }) };
  };
  it('is kept quietly, with a key of its own, and a send waits for it', async () => {
    const { app, calls, store } = setup();
    const kept = keepDraft(store, app, 'keep');
    await runActions({ action: 'submit', params: { name: 'send' } }, store, app);
    expect(await kept).toBe(true);
    expect(calls.map((c) => c[0])).toEqual(['keep', 'send']);
    expect(calls[0]![2]).not.toBe('k1');
    expect(calls[1]![2]).toBe('k1');
  });
  it('says so when it could not be kept', async () => {
    const { app, store } = setup(false);
    expect(await keepDraft(store, app, 'keep')).toBe(false);
  });
  it('marks the form to be started again from the next answer', async () => {
    const { app, store } = setup();
    await runActions({ action: 'reset' }, store, app);
    expect(store.get().__reset).toBe(true);
  });
});
