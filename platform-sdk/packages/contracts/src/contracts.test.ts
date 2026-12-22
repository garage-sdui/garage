import { describe, expect, it } from 'vitest';
import { canonicalType, checkContracts, generateTypes, shortType, type Contract } from './index.js';

const base = (over: Partial<Contract> & { id: Contract['id'] }): Contract => ({
  description: 'A card for one vehicle.',
  props: { type: 'object', properties: { vin: { type: 'string' }, make: { type: 'string' } }, required: ['vin'], additionalProperties: false },
  example: { vin: 'X' },
  fallback: { type: 'Text', props: { text: 'Update the app.' } },
  ...over,
});
const core = (name: string): Contract => ({ id: `core.${name}.v1`, description: name, props: { type: 'object', properties: {}, additionalProperties: false }, example: {} });

describe('canonical type names', () => {
  it('canonical forms', () => {
    expect(canonicalType('Card')).toBe('core.Card.v1');
    expect(canonicalType('Card.v2')).toBe('core.Card.v2');
    expect(canonicalType('vehicles.VinCard')).toBe('vehicles.VinCard.v1');
    expect(canonicalType('vehicles.VinCard.v3')).toBe('vehicles.VinCard.v3');
    expect(canonicalType('core.Card.v1')).toBe('core.Card.v1');
  });
  it('refuses a malformed name', () => {
    for (const bad of ['card', 'a.b.c.d', '', 'vehicles.vinCard', 'Card.v0', 'vehicles.VinCard.v', 'Vehicles.VinCard']) expect(() => canonicalType(bad), bad).toThrow(RangeError);
  });
  it('shortType is the form a screen file uses', () => {
    expect(shortType('core.Card.v1')).toBe('Card');
    expect(shortType('core.Card.v2')).toBe('Card.v2');
    expect(shortType('vehicles.VinCard.v1')).toBe('vehicles.VinCard');
    expect(shortType('vehicles.VinCard.v2')).toBe('vehicles.VinCard.v2');
  });
});

describe('checkContracts', () => {
  const text = core('Text');
  it('accepts a good set', () => {
    expect(checkContracts([text, base({ id: 'vehicles.VinCard.v1' })])).toEqual([]);
  });
  it('fallback must be core only', () => {
    const other = base({ id: 'vehicles.X.v1', fallback: { type: 'vehicles.VinCard', props: {} } });
    const [msg, ...rest] = checkContracts([text, base({ id: 'vehicles.VinCard.v1' }), other]);
    expect(rest).toEqual([]);
    expect(msg).toContain('vehicles.X.v1');
    expect(msg).toContain('vehicles.VinCard');
    const self = checkContracts([text, base({ id: 'vehicles.VinCard.v1', fallback: { type: 'vehicles.VinCard', props: {} } })]);
    expect(self).toHaveLength(1);
    const none = checkContracts([text, { ...base({ id: 'vehicles.VinCard.v1' }), fallback: undefined }]);
    expect(none.join()).toContain('fallback is required');
  });
  it('a fallback to a core component that does not exist is refused', () => {
    expect(checkContracts([base({ id: 'vehicles.VinCard.v1' })]).join()).toContain('"Text"');
  });
  it('additive only within a version', () => {
    const previous = [text, base({ id: 'vehicles.VinCard.v1' })];
    const dropped = base({ id: 'vehicles.VinCard.v1', props: { type: 'object', properties: { make: { type: 'string' } }, required: [], additionalProperties: false } });
    expect(checkContracts([text, dropped], previous)).toEqual(['vehicles.VinCard.v1: prop "vin" was removed; make vehicles.VinCard.v2']);
    const optional = base({ id: 'vehicles.VinCard.v1', props: { type: 'object', properties: { vin: { type: 'string' }, make: { type: 'string' }, year: { type: 'number' } }, required: ['vin'], additionalProperties: false } });
    expect(checkContracts([text, optional], previous)).toEqual([]);
    const required = base({ id: 'vehicles.VinCard.v1', props: { type: 'object', properties: { vin: { type: 'string' }, year: { type: 'number' } }, required: ['vin', 'year'], additionalProperties: false } });
    expect(checkContracts([text, required], previous).join()).toContain('prop "year" is required');
    const gone = checkContracts([text], previous);
    expect(gone.join()).toContain('vehicles.VinCard.v1: was removed');
  });
  it('the example has the required props', () => {
    expect(checkContracts([text, base({ id: 'vehicles.VinCard.v1', example: {} })]).join()).toContain('example is missing required prop "vin"');
  });
  it('an id used twice or not a valid id is refused', () => {
    expect(checkContracts([text, text]).join()).toContain('twice');
    expect(checkContracts([text, base({ id: 'vehicles.vinCard.v1' as Contract['id'] })]).join()).toContain('not a valid component id');
  });
});

describe('generateTypes', () => {
  it('writes one props type for each domain contract and none for core', () => {
    const out = generateTypes([core('Card'), base({ id: 'vehicles.VinCard.v1', props: { type: 'object', properties: { vin: { type: 'string' }, make: { type: 'string' }, year: { type: 'integer' }, kind: { enum: ['car', 'van'] }, tags: { type: 'array', items: { type: 'string' } }, odd: { anyOf: [{ type: 'string' }, { type: 'number' }] } }, required: ['vin'], additionalProperties: false } })]);
    expect(out).toContain('export interface VehiclesVinCardV1Props {');
    expect(out).toContain('vin: string;');
    expect(out).toContain('make?: string;');
    expect(out).toContain('year?: number;');
    expect(out).toContain("kind?: 'car' | 'van';");
    expect(out).toContain('tags?: string[];');
    expect(out).toContain('odd?: unknown;');
    expect(out).not.toContain('CoreCard');
  });
});
