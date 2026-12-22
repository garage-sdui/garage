import DataLoader from 'dataloader';

export interface OfVehicle { vehicleId: string; rows: { id: string; vehicleId: string }[]; summary: Record<string, unknown> | null }
type Call = <T>(path: string) => Promise<T>;

/** What the service takes in one call. */
const MANY = 50;

/**
 * GraphQL asks for the fuel of each vehicle on its own. This gathers every vehicle one GraphQL request asks about and
 * makes one call to the service instead of one per vehicle. Make it anew for every request: what it remembers belongs
 * to one person.
 */
export function createBatches(call: Call) {
  const made = new Map<number, DataLoader<string, OfVehicle | undefined>>();
  /** One loader for each page size: the first 1 and the first 5 are different questions. */
  const sized = (first: number) => {
    let loader = made.get(first);
    if (!loader) {
      loader = new DataLoader<string, OfVehicle | undefined>(async (ids) => {
        const { vehicles } = await call<{ vehicles: OfVehicle[] }>(`/logs/by-vehicle?ids=${ids.map(encodeURIComponent).join(',')}&first=${first}`);
        const found = new Map(vehicles.map((v) => [v.vehicleId, v]));
        return ids.map((id) => found.get(id));
      }, { maxBatchSize: MANY });
      made.set(first, loader);
    }
    return loader;
  };
  return {
    logsOf: async (vehicleId: string, first: number) => (await sized(first).load(vehicleId))?.rows ?? [],
    summaryOf: async (vehicleId: string) => (await sized(1).load(vehicleId))?.summary ?? null,
  };
}
