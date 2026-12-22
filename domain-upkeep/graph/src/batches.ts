import DataLoader from 'dataloader';

export interface Car { make: string; model: string; year: number }
type Row = { id: string };
type Call = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>;

/** What the service takes in one call. */
const MANY = 50;

/**
 * GraphQL asks for the recalls and requests of each vehicle on its own. These gather everything one GraphQL request
 * asks for and make one call to the service instead of one per vehicle. Make them anew for every request: what they
 * remember belongs to one person.
 */
export function createBatches(call: Call) {
  const requests = perSize((first) => new DataLoader<string, Row[]>(async (ids) => {
    const { vehicles } = await call<{ vehicles: { vehicleId: string; rows: Row[] }[] }>(`/requests/by-vehicle?ids=${ids.map(encodeURIComponent).join(',')}&first=${first}`);
    const found = new Map(vehicles.map((v) => [v.vehicleId, v.rows]));
    return ids.map((id) => found.get(id) ?? []);
  }, { maxBatchSize: MANY }));

  const recalls = perSize((first) => new DataLoader<Car, (Row & { recorded: boolean })[], string>(async (cars) => {
    const out = await call<{ cars: { rows: Row[]; recorded: boolean; message?: string }[] }>('/recalls/by-car', { method: 'POST', body: { cars, first } });
    // An error for one car is an error for that vehicle's field only.
    return out.cars.map((c) => (c.message ? new Error(c.message) : c.rows.map((r) => ({ ...r, recorded: c.recorded }))));
  }, { maxBatchSize: MANY, cacheKeyFn: (c) => `${c.make}|${c.model}|${c.year}` }));

  return {
    requestsOf: (vehicleId: string, first: number) => requests(first).load(vehicleId),
    recallsOf: ({ make, model, year }: Car, first: number) => recalls(first).load({ make, model, year }),
  };
}

/** One loader for each page size: `a: recalls(first: 1)` and `b: recalls(first: 5)` are different questions. */
function perSize<L>(make: (first: number) => L) {
  const made = new Map<number, L>();
  return (first: number): L => {
    let loader = made.get(first);
    if (!loader) made.set(first, (loader = make(first)));
    return loader;
  };
}
