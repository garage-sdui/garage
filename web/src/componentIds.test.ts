import { describe, expect, it } from 'vitest';
import { registeredIds } from '@garage/components-web';
import { componentIds } from './componentIds';
import { registerDomains } from './domains';

registerDomains();

describe('the components this app says it contains', () => {
  it('the server list is the list of what the browser registered', () => {
    expect(componentIds()).toEqual(registeredIds());
  });
  it('includes the vehicles team component and all of core', () => {
    expect(componentIds()).toContain('vehicles.VinCard.v1');
    expect(componentIds()).toContain('core.Card.v1');
  });
});
