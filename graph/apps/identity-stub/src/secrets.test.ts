import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllEnvs());

describe('starting without a shared secret', () => {
  it('refuses to start when TEAM_SECRET is not set', async () => {
    vi.stubEnv('EXCHANGE_SECRET', 'something');
    vi.stubEnv('TEAM_SECRET', '');
    vi.resetModules();
    await expect(import('./server.js')).rejects.toThrow('TEAM_SECRET is not set');
  }, 30_000);
  it('refuses to start when EXCHANGE_SECRET is not set', async () => {
    vi.stubEnv('TEAM_SECRET', 'something');
    vi.stubEnv('EXCHANGE_SECRET', '');
    vi.resetModules();
    await expect(import('./server.js')).rejects.toThrow('EXCHANGE_SECRET is not set');
  }, 30_000);
});
