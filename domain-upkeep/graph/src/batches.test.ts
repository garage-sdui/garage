import { describe, expect, it } from 'vitest';
import { createBatches } from './batches.js';

const FORD = { make: 'FORD', model: 'F-150', year: 2013 };
const TESLA = { make: 'Tesla', model: 'Model 3', year: 2021 };

/** A stand-in for the service: it answers like the real one and remembers what it was asked. */
function service(options: { down?: boolean; failFor?: string } = {}) {
  const calls: { path: string; body?: unknown }[] = [];
  const call = async <T,>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> => {
    calls.push({ path, ...(init.body !== undefined && { body: init.body }) });
    if (options.down) throw new Error('The service did not answer');
    const url = new URL(path, 'http://service');
    if (url.pathname === '/requests/by-vehicle') {
      return { vehicles: url.searchParams.get('ids')!.split(',').map((id) => ({ vehicleId: id, rows: [{ id: `${id}-r` }] })) } as T;
    }
    const { cars } = init.body as { cars: { make: string }[] };
    return { cars: cars.map((c) => (c.make === options.failFor ? { rows: [], recorded: false, message: 'The recall source is down.' } : { rows: [{ id: `${c.make}-1` }], recorded: true })) } as T;
  };
  return { calls, call };
}

describe('one call for a list of vehicles', () => {
  it('asks for the requests of every vehicle at once, and gives each its own', async () => {
    const { calls, call } = service();
    const batches = createBatches(call);
    const rows = await Promise.all(['v1', 'v2', 'v3'].map((id) => batches.requestsOf(id, 5)));
    expect(rows).toEqual([[{ id: 'v1-r' }], [{ id: 'v2-r' }], [{ id: 'v3-r' }]]);
    expect(calls.map((c) => decodeURIComponent(c.path))).toEqual(['/requests/by-vehicle?ids=v1,v2,v3&first=5']);
  });

  it('asks for the recalls of every car at once, and for the same car once', async () => {
    const { calls, call } = service();
    const batches = createBatches(call);
    const rows = await Promise.all([FORD, TESLA, { ...FORD, id: 'another' }].map((car) => batches.recallsOf(car, 2)));
    expect(rows.map((r) => r.map((x) => x.id))).toEqual([['FORD-1'], ['Tesla-1'], ['FORD-1']]);
    expect(rows[0]![0]).toMatchObject({ recorded: true });
    expect(calls).toEqual([{ path: '/recalls/by-car', body: { cars: [FORD, TESLA], first: 2 } }]);
  });

  it('keeps questions with different sizes apart', async () => {
    const { calls, call } = service();
    const batches = createBatches(call);
    await Promise.all([batches.requestsOf('v1', 1), batches.requestsOf('v1', 9)]);
    expect(calls).toHaveLength(2);
  });

  it('sends at most 50 at a time', async () => {
    const { calls, call } = service();
    const batches = createBatches(call);
    await Promise.all(Array.from({ length: 60 }, (_, i) => batches.requestsOf(`v${i}`, 5)));
    expect(calls.map((c) => new URL(c.path, 'http://service').searchParams.get('ids')!.split(',').length)).toEqual([50, 10]);
  });

  it('fails only the car that could not be answered', async () => {
    const batches = createBatches(service({ failFor: 'Tesla' }).call);
    const [ford, tesla] = await Promise.allSettled([batches.recallsOf(FORD, 2), batches.recallsOf(TESLA, 2)]);
    expect(ford.status).toBe('fulfilled');
    expect(tesla).toMatchObject({ status: 'rejected', reason: { message: 'The recall source is down.' } });
  });

  it('fails every vehicle when the service does not answer', async () => {
    const batches = createBatches(service({ down: true }).call);
    const all = await Promise.allSettled([batches.requestsOf('v1', 5), batches.requestsOf('v2', 5)]);
    expect(all.map((r) => r.status)).toEqual(['rejected', 'rejected']);
  });
});
