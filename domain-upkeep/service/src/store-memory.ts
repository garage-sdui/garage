import { countByStatus, MAX_PER_DAY, pageOf, SEED, type Claim, type ServiceRequest } from './db.js';

/**
 * The same answers as db.ts, kept in memory, for running on a computer with no DynamoDB (without Docker).
 * Everything is lost when the service stops. UPKEEP_STORE=memory chooses it.
 */
const requests = new Map<string, Record<string, unknown>>();
const days = new Map<string, number>();
const keys = new Map<string, { hash: string; done?: { status: number; body: string }; expires: number }>();

const at = (tenant: string, id: string) => `${tenant} ${id}`;
const allOf = (tenant: string) => [...requests.values()].filter((r) => r.tenant === tenant);

export async function migrate(): Promise<void> {
  if (requests.size > 0) return;
  let seq = Date.now() - SEED.length;
  for (const r of SEED) await addRequest(r, seq++);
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
