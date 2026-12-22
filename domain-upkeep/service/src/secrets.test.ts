// Loaded here, so the time this large package takes to load is not counted in the test.
import '@garage/subgraph-kit';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The test runner sets NODE_ENV to test, so the service does not listen.
process.env.UPKEEP_STORE = 'memory';
afterEach(() => vi.unstubAllEnvs());

describe('starting without a shared secret', () => {
  it('refuses to start when INTERNAL_SECRET is not set', async () => {
    vi.stubEnv('INTERNAL_SECRET', '');
    await expect(import('./server.js')).rejects.toThrow('INTERNAL_SECRET is not set');
  }, 30_000);
});
