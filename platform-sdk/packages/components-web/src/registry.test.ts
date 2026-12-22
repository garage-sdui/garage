import { describe, expect, it } from 'vitest';
import { componentFor, registerComponent, registeredIds } from './registry.js';

describe('the components an app contains', () => {
  it('registeredIds lists core and registered domain components', () => {
    expect(registeredIds()).toContain('core.Card.v1');
    expect(registeredIds()).not.toContain('vehicles.VinCard.v1');
    registerComponent('vehicles.VinCard', () => null);
    registerComponent('vehicles.VinCard', () => null);
    const ids = registeredIds();
    expect(ids).toContain('vehicles.VinCard.v1');
    expect([...ids].sort()).toEqual([...ids]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('a name that is not a component name is refused when registered', () => {
    expect(() => registerComponent('vinCard', () => null)).toThrow(RangeError);
  });

  it('a screen may spell a component name any way', () => {
    registerComponent('vehicles.VinCard', () => null);
    expect(componentFor('vehicles.VinCard.v1')).toBe(componentFor('vehicles.VinCard'));
    expect(componentFor('core.Card.v1')).toBe(componentFor('Card'));
    expect(componentFor('Card')).toBeDefined();
    expect(componentFor('Nope')).toBeUndefined();
    expect(componentFor('Card.v2')).toBeUndefined();
  });
});
