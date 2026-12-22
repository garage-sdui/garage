import { describe, expect, it } from 'vitest';
import { createBatches } from './batches.js';

const setup = () => {
  const paths: string[] = [];
  const batches = createBatches(async <T>(path: string) => {
    paths.push(path);
    const ids = new URL(path, 'http://x').searchParams.get('ids')!.split(',');
    // Answered in another order, and without v3: the loader must not depend on either.
    return { vehicles: ids.filter((id) => id !== 'v3').reverse().map((vehicleId) => ({ vehicleId, rows: [{ id: `log-${vehicleId}`, vehicleId }], summary: { fills: 1, of: vehicleId } })) } as T;
  });
  return { paths, batches };
};

describe('the fuel of a list of vehicles', () => {
  it('is one call to the service, and each vehicle gets its own', async () => {
    const { paths, batches } = setup();
    const [a, b, c] = await Promise.all(['v1', 'v2', 'v3'].map((id) => batches.logsOf(id, 5)));
    expect(paths).toHaveLength(1);
    expect([a![0]!.id, b![0]!.id, c]).toEqual(['log-v1', 'log-v2', []]);
  });
  it('asks once for the totals of a list, and gives nothing where there is nothing', async () => {
    const { paths, batches } = setup();
    expect(await Promise.all(['v1', 'v3'].map((id) => batches.summaryOf(id)))).toEqual([{ fills: 1, of: 'v1' }, null]);
    expect(paths).toHaveLength(1);
  });
});
