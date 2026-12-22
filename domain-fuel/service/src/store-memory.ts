import { newestFirst, SEED, type Claim } from './db.js';
import type { FuelLog, Station } from './rules.js';

/**
 * The same answers as db.ts, kept in memory, for running on a computer with no DynamoDB (without Docker).
 * Everything is lost when the service stops. FUEL_STORE=memory chooses it.
 */
const logs = new Map<string, FuelLog & { seq: number }>();
const drafts = new Map<string, Record<string, unknown>>();
const areas = new Map<string, Station[]>();
const keys = new Map<string, { hash: string; done?: { status: number; body: string }; expires: number }>();
let seq = 0;

const at = (tenant: string, id: string) => `${tenant} ${id}`;
const strip = ({ seq: _seq, ...log }: FuelLog & { seq: number }): FuelLog => log;

export async function migrate(): Promise<void> {
  if (logs.size === 0) for (const log of SEED) await addLog(log);
}
export async function addLog(log: FuelLog): Promise<void> {
  if (logs.has(at(log.tenant, log.id))) throw new Error('That fill-up is already there.');
  logs.set(at(log.tenant, log.id), { ...log, seq: (seq += 1) });
}
export const logsOf = async (tenant: string): Promise<FuelLog[]> => newestFirst([...logs.values()].filter((l) => l.tenant === tenant) as never[]).map(strip);
export const logsOfVehicle = async (tenant: string, vehicleId: string): Promise<FuelLog[]> => (await logsOf(tenant)).filter((l) => l.vehicleId === vehicleId);

export async function saveDraft(tenant: string, sub: string, draft: Record<string, unknown>): Promise<void> { drafts.set(at(tenant, sub), draft); }
export async function readDraft(tenant: string, sub: string): Promise<Record<string, unknown> | undefined> { return drafts.get(at(tenant, sub)); }
export async function dropDraft(tenant: string, sub: string): Promise<void> { drafts.delete(at(tenant, sub)); }

export async function keepStations(area: string, stations: Station[]): Promise<void> {
  areas.set(area, stations);
  if (areas.size > 200) areas.delete(areas.keys().next().value as string);
}
export async function keptStations(area: string): Promise<Station[] | undefined> { return areas.get(area); }

export async function claimKey(tenant: string, key: string, hash: string): Promise<Claim> {
  const held = keys.get(at(tenant, key));
  if (!held || held.expires < Date.now()) {
    keys.set(at(tenant, key), { hash, expires: Date.now() + 86_400_000 });
    return 'claimed';
  }
  if (held.hash !== hash) return 'different';
  return held.done ? { status: held.done.status, body: JSON.parse(held.done.body) as unknown } : 'busy';
}
export async function finishKey(tenant: string, key: string, hash: string, status: number, body: unknown): Promise<void> {
  keys.set(at(tenant, key), { hash, done: { status, body: JSON.stringify(body) }, expires: Date.now() + 86_400_000 });
}
export async function releaseKey(tenant: string, key: string): Promise<void> { keys.delete(at(tenant, key)); }
