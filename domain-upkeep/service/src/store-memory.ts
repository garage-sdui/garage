import { countByStatus, MAX_PER_DAY, pageOf, SEED, WAITING, type Claim, type ServiceRequest, type WeekPlan } from './db.js';
import type { PlannedJob } from './workshop.js';

/**
 * The same answers as db.ts, kept in memory, for running on a computer with no DynamoDB (without Docker).
 * Everything is lost when the service stops. UPKEEP_STORE=memory chooses it.
 */
const requests = new Map<string, Record<string, unknown>>();
const days = new Map<string, number>();
const weeks = new Map<string, WeekPlan>();
const keys = new Map<string, { hash: string; done?: { status: number; body: string }; expires: number }>();

const at = (tenant: string, id: string) => `${tenant} ${id}`;
const allOf = (tenant: string) => [...requests.values()].filter((r) => r.tenant === tenant);

export async function migrate(): Promise<void> {
  if (requests.size > 0) return;
  let seq = Date.now() - SEED.length;
  for (const r of SEED) await addRequest(r, seq++);
  for (const r of WAITING) await addRequest(r, 0);
}

export async function addRequest(r: ServiceRequest, seq = Date.now()): Promise<'added' | 'day-full'> {
  if (requests.has(at(r.tenant, r.id))) throw new Error('That request is already there.');
  if (r.scheduledFor) {
    const booked = days.get(at(r.tenant, r.scheduledFor)) ?? 0;
    if (booked >= MAX_PER_DAY) return 'day-full';
    days.set(at(r.tenant, r.scheduledFor), booked + 1);
  }
  requests.set(at(r.tenant, r.id), { ...r, seq });
  return 'added';
}

export async function listRequests(tenant: string, o: Parameters<typeof pageOf>[1]) {
  return pageOf(allOf(tenant), o);
}

export async function bookedOn(tenant: string, day: string): Promise<number> {
  return days.get(at(tenant, day)) ?? 0;
}

export async function statsFor(tenant: string): Promise<{ label: string; count: number }[]> {
  return countByStatus(allOf(tenant));
}

export const weekPlan = async (tenant: string, week: string): Promise<WeekPlan> => weeks.get(at(tenant, week)) ?? { version: 0, jobs: [] };
export const openRequests = async (tenant: string): Promise<ServiceRequest[]> =>
  allOf(tenant).filter((r) => r.status !== 'done').sort((a, b) => String(a.requestedOn).localeCompare(String(b.requestedOn)) || (a.seq as number) - (b.seq as number)).map(({ seq: _seq, ...r }) => r as unknown as ServiceRequest);
export async function saveWeek(tenant: string, week: string, version: number, jobs: PlannedJob[], joined: ServiceRequest[], left: ServiceRequest[]): Promise<'saved' | 'stale'> {
  if ((weeks.get(at(tenant, week))?.version ?? 0) !== version || joined.some((r) => requests.get(at(tenant, r.id))?.plannedWeek)) return 'stale';
  weeks.set(at(tenant, week), { version: version + 1, jobs });
  for (const r of joined) requests.set(at(tenant, r.id), { ...requests.get(at(tenant, r.id)), plannedWeek: week, status: 'scheduled' });
  for (const r of left) {
    const { plannedWeek: _gone, ...rest } = requests.get(at(tenant, r.id))!;
    requests.set(at(tenant, r.id), { ...rest, status: r.scheduledFor ? 'scheduled' : 'requested' });
  }
  return 'saved';
}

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
export async function releaseKey(tenant: string, key: string): Promise<void> {
  keys.delete(at(tenant, key));
}
