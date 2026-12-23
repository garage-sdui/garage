import { describe, expect, it } from 'vitest';
import { hasFor, readParams } from './build.js';

const file = { id: 'orders.detail', title: 'Order', params: { id: { type: 'id' as const, required: true }, n: { type: 'number' as const }, kind: { type: 'choice' as const, choices: ['a', 'b'] }, day: { type: 'date' as const, default: '2026-01-02' } }, layout: { root: 'p', elements: {} } };

describe('params', () => {
  it('reads only what the screen declares, typed, with defaults', () => {
    const r = readParams(file, { id: 'o-7', n: '3', kind: 'a', other: 'x' });
    expect(r.params).toEqual({ id: 'o-7', n: '3', kind: 'a', day: '2026-01-02' });
    expect(r.variables).toEqual({ id: 'o-7', n: 3, kind: 'a', day: '2026-01-02' });
  });
  it('refuses a missing id, a bad id, a bad number and a bad date, and drops a choice that is not offered', () => {
    expect(() => readParams(file, {})).toThrow(/needs "id"/);
    expect(() => readParams(file, { id: "x'; drop" })).toThrow(/not a valid id/);
    expect(() => readParams(file, { id: 'a', n: 'abc' })).toThrow(/must be a number/);
    expect(() => readParams(file, { id: 'a', day: 'nope' })).toThrow(/must be a date/);
    expect(readParams(file, { id: 'a', kind: 'zzz' }).params.kind).toBeUndefined();
  });
});

describe('which components an app has', () => {
  const app = { app: 'garage-web', platform: 'web', rendererVersion: '1.1.0', components: [] as string[] };
  it('the list an app sends decides, core included', () => {
    const has = hasFor({ ...app, components: ['core.Card.v1', 'vehicles.VinCard.v1'] })!;
    expect(has('core.Card.v1')).toBe(true);
    expect(has('vehicles.VinCard.v1')).toBe(true);
    expect(has('core.Details.v1')).toBe(false);
  });
});

describe('what an app can draw', () => {
  it('is what it says, or the core components when it says nothing', () => {
    expect(hasFor({ components: ['core.Text.v1'] })('core.Card.v1')).toBe(false);
    for (const client of [{}, { components: null }]) {
      expect(hasFor(client)('core.Card.v1')).toBe(true);
      expect(hasFor(client)('vehicles.VinCard.v1')).toBe(false);
    }
  });
});
