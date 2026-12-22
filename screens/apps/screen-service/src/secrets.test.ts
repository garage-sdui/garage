// Loaded here, so the time this large package takes to load is not counted in the test.
import '@garage/subgraph-kit';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllEnvs());

describe('starting without a shared secret', () => {
  it('refuses to start when TEAM_SECRET is not set', async () => {
    vi.stubEnv('TEAM_SECRET', '');
    await expect(import('./server.js')).rejects.toThrow('TEAM_SECRET is not set');
  }, 30_000);
});
