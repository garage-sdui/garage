import { describe, expect, it } from 'vitest';
import { MemoryBackend, Registry } from '@garage/registry';
import { createOwnerLookup, createRateLimit, readClientError } from './owner.js';

const ME = { by: 'Vera', namespace: '*' };
const moduleDoc = (owner: string) => ({ id: 'vehicles', owner, screens: ['vehicles.detail'], nav: [], subgraph: 'vehicles', repo: 'acme/domain-vehicles', screensDir: 'screens', flags: [] });

describe('who owns the screen an error came from', () => {
  it('is the module named by the start of the key, variants included', async () => {
    const registry = new Registry(new MemoryBackend());
    await registry.putDoc('module', 'vehicles', moduleDoc('team-vehicles'), ME);
    const owner = createOwnerLookup(registry);
    expect(await owner('vehicles.detail')).toEqual({ module: 'vehicles', owner: 'team-vehicles' });
    expect(await owner('vehicles.detail~manager')).toEqual({ module: 'vehicles', owner: 'team-vehicles' });
    expect(await owner('nothing.here')).toBeUndefined();
    expect(await owner('not a key')).toBeUndefined();
  });

  it('keeps an answer for a minute, then asks again', async () => {
    const registry = new Registry(new MemoryBackend());
    await registry.putDoc('module', 'vehicles', moduleDoc('team-vehicles'), ME);
    let now = 1_000_000;
    const owner = createOwnerLookup(registry, 60_000, () => now);
    expect((await owner('vehicles.detail'))?.owner).toBe('team-vehicles');
    await registry.putDoc('module', 'vehicles', moduleDoc('team-garage'), ME);
    now += 30_000;
    expect((await owner('vehicles.detail'))?.owner).toBe('team-vehicles');
    now += 31_000;
    expect((await owner('vehicles.detail'))?.owner).toBe('team-garage');
  });
});

describe('an error a screen reports', () => {
  it('is a screen, a message, and optionally an element', () => {
    expect(readClientError({ screen: 'vehicles.detail', element: 'vin', message: 'Cannot read props' })).toEqual({ screen: 'vehicles.detail', element: 'vin', message: 'Cannot read props' });
    expect(readClientError({ screen: 'vehicles.detail', message: 'x' })).toEqual({ screen: 'vehicles.detail', message: 'x' });
  });
  it('client error over 2 KB is refused', () => {
    expect(() => readClientError({ screen: 'vehicles.detail', message: 'x'.repeat(3000) })).toThrow(/2 KB/);
  });
  it('is refused when it is not a screen or has no message', () => {
    expect(() => readClientError({ screen: '../x', message: 'm' })).toThrow(/screen/);
    expect(() => readClientError({ screen: 'vehicles.detail', message: '' })).toThrow(/message/);
    expect(() => readClientError(null)).toThrow();
  });
});

describe('how often one person may report', () => {
  it('lets a number through each minute, then waits, then lets more', () => {
    let now = 0;
    const limit = createRateLimit(3, () => now);
    expect([limit('u1'), limit('u1'), limit('u1'), limit('u1')]).toEqual([true, true, true, false]);
    expect(limit('u2')).toBe(true);
    now += 61_000;
    expect(limit('u1')).toBe(true);
  });
  it('does not keep everyone it has ever seen', () => {
    let now = 0;
    const limit = createRateLimit(3, () => now);
    for (let i = 0; i < 1500; i += 1) limit(`u${i}`);
    now += 61_000;
    limit('late');
    expect(limit.size()).toBeLessThan(10);
  });
});
