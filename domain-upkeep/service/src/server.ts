import { tracingMiddleware } from '@garage/subgraph-kit';
import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_PER_DAY, type ServiceRequest } from './db.js';
import { addRequest, bookedOn, claimKey, finishKey, listRequests, migrate, openRequests, releaseKey, saveWeek, statsFor, weekPlan } from './store.js';
import { BAYS, HALVES, mondayOf, planProblems, SLOTS, slotOf, type PlannedJob } from './workshop.js';

const port = Number(process.env.PORT ?? 5610);
// A shared secret has no default: the code is public. The local stack's deploy/compose.yml sets one.
const secret = process.env.INTERNAL_SECRET ?? '';
if (!secret) throw new Error('INTERNAL_SECRET is not set. Give this service the secret it shares with the services that call it.');
const recorded = JSON.parse(readFileSync(join(process.cwd(), 'service', 'fixtures', 'recalls.json'), 'utf8')) as Record<string, Recall[]>;

interface Recall { id: string; title: string; component: string; reportedOn: string; summary: string }
const DAYS_AHEAD = 60;
/** What is wrong with a booking day, in words for the person, or nothing. Weekdays only, tomorrow to 60 days away, three a day. */
export async function dayProblem(tenantId: string, day: string, today = new Date()): Promise<string | undefined> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 'Pick the day you want.';
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return 'That is not a real date.';
  const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const away = Math.round((date.getTime() - start) / 86_400_000);
  if (away < 1) return 'Pick a day from tomorrow on.';
  if (away > DAYS_AHEAD) return `We book up to ${DAYS_AHEAD} days ahead.`;
  if ([0, 6].includes(date.getUTCDay())) return 'We book Monday to Friday.';
  if ((await bookedOn(tenantId, day)) >= MAX_PER_DAY) return 'That day is full. Pick another.';
  return undefined;
}

const cache = new Map<string, { at: number; rows: Recall[]; recorded: boolean }>();
const DAY = 86_400_000;

/** Recalls from NHTSA's free service, kept for a day. If it cannot be reached, a recorded real answer is used and flagged. */
async function recallsFor(make: string, model: string, year: number): Promise<{ rows: Recall[]; recorded: boolean }> {
  const key = `${make}|${model}|${year}`.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit;
  let found: { rows: Recall[]; recorded: boolean } | undefined;
  if (process.env.NHTSA_OFFLINE !== '1' && process.env.NHTSA_DOWN !== '1') {
    try {
      const response = await fetch(`https://api.nhtsa.gov/recalls/recallsByVehicle?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&modelYear=${year}`, { signal: AbortSignal.timeout(3500) });
      if (response.ok) {
        const body = (await response.json()) as { results?: { NHTSACampaignNumber: string; Component: string; ReportReceivedDate: string; Summary: string }[] };
        found = {
          recorded: false,
          rows: (body.results ?? []).slice(0, 12).map((r) => {
            const [d, m, y] = r.ReportReceivedDate.split('/');
            return { id: r.NHTSACampaignNumber, component: r.Component, title: r.Component.split(':').map((s) => s.toLowerCase()).join(' › ').replace(/^./, (c) => c.toUpperCase()), reportedOn: `${y}-${m}-${d}`, summary: (r.Summary ?? '').slice(0, 300) };
          }),
        };
      }
    } catch { /* use the recorded answer */ }
  }
  if (process.env.NHTSA_DOWN === '1') throw new Error('The recall source is down.');
  found ??= { rows: recorded[key] ?? [], recorded: true };
  cache.set(key, { at: Date.now(), ...found });
  // The cache is bounded: the oldest answers go first.
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  return found;
}

export const app = express();
app.disable('x-powered-by');
app.use(tracingMiddleware('upkeep-service', { log: true }));
app.use(express.json({ limit: '100kb' }));
app.get('/health', (_req, res) => void res.json({ ok: true, service: 'upkeep-service' }));
app.use((req, res, next) => {
  if (req.header('x-garage-internal') !== secret || !req.header('x-garage-tenant')) return void res.status(401).json({ message: 'Not allowed.' });
  next();
});
const tenant = (req: express.Request) => req.header('x-garage-tenant')!;
/** The person's permissions, as the graph passed them on. The service checks them again (AGENTS.md). */
const permissions = (req: express.Request) => new Set((req.header('x-garage-permissions') ?? '').split(',').map((p) => p.trim()).filter(Boolean));
const needs = (permission: string): express.RequestHandler => (req, res, next) => {
  if (!permissions(req).has(permission)) return void res.status(403).json({ message: `That needs the permission ${permission}.` });
  next();
};
/** Whoever manages upkeep sees every request of the business. Anyone else sees the requests they made. */
const ownOnly = (req: express.Request) => !permissions(req).has('upkeep:manage');
/** Whose requests to list. Someone who does not manage upkeep sees their own, whatever the query asks for. */
const whose = (req: express.Request) => (ownOnly(req) ? req.header('x-garage-sub') ?? '-' : String(req.query.requestedBy ?? ''));
const pageSize = (first: string) => Math.max(1, Math.min(Number(first) || 20, 50));
/** The most vehicles or cars one call may ask about. */
const MANY = 50;
/** Passes a failed query on to the error handler instead of leaving the request hanging. */
const wrap = (fn: (req: express.Request, res: express.Response) => Promise<unknown>): express.RequestHandler => (req, res, next) => void fn(req, res).catch(next);

app.get('/recalls', needs('upkeep:read'), async (req, res) => {
  const { make = '', model = '', year = '0', first = '10' } = req.query as Record<string, string>;
  if (!make || !model || !Number(year)) return void res.json({ rows: [], recorded: false });
  try {
    const out = await recallsFor(make, model, Number(year));
    res.json({ rows: out.rows.slice(0, Math.min(Number(first), 50)), recorded: out.recorded });
  } catch (error) {
    res.status(503).json({ message: error instanceof Error ? error.message : 'Unavailable' });
  }
});
/** The recalls of several cars, in the order asked. A car that cannot be answered says why; the others are not lost. */
app.post('/recalls/by-car', needs('upkeep:read'), wrap(async (req, res) => {
  const { cars, first = 10 } = (req.body ?? {}) as { cars?: { make?: string; model?: string; year?: number }[]; first?: number };
  if (!Array.isArray(cars) || cars.length > MANY) return void res.status(400).json({ message: `Send a list of at most ${MANY} cars.` });
  res.json({ cars: await Promise.all(cars.map(async (car) => {
    if (!car?.make || !car.model || !Number(car.year)) return { rows: [], recorded: false };
    try {
      const out = await recallsFor(String(car.make), String(car.model), Number(car.year));
      return { rows: out.rows.slice(0, Math.min(Number(first), 50)), recorded: out.recorded };
    } catch (error) {
      return { rows: [], recorded: false, message: error instanceof Error ? error.message : 'Unavailable' };
    }
  })) });
}));
app.get('/requests', needs('upkeep:read'), wrap(async (req, res) => {
  const { status = '', vehicleId = '', first = '20', after = '0' } = req.query as Record<string, string>;
  res.json(await listRequests(tenant(req), { status, vehicleId, requestedBy: whose(req), first: pageSize(first), after: Math.max(0, Number(after) || 0) }));
}));
/** The requests of several vehicles, in the order asked. */
app.get('/requests/by-vehicle', needs('upkeep:read'), wrap(async (req, res) => {
  const { ids = '', first = '20' } = req.query as Record<string, string>;
  const vehicles = ids.split(',').filter(Boolean);
  if (vehicles.length > MANY) return void res.status(400).json({ message: `Ask for at most ${MANY} vehicles.` });
  res.json({ vehicles: await Promise.all(vehicles.map(async (vehicleId) => ({ vehicleId, rows: (await listRequests(tenant(req), { status: '', vehicleId, requestedBy: whose(req), first: pageSize(first), after: 0 })).rows }))) });
}));
app.get('/requests/stats', needs('upkeep:read'), wrap(async (req, res) => res.json({ rows: ownOnly(req) ? [] : await statsFor(tenant(req)) })));
app.post('/requests', needs('upkeep:request'), wrap(async (req, res) => {
  const key = req.header('idempotency-key');
  const hash = createHash('sha256').update(JSON.stringify(req.body ?? {})).digest('hex');
  if (key) {
    const claim = await claimKey(tenant(req), key, hash);
    if (claim === 'different') return void res.status(409).json({ message: 'That key was used with different values.' });
    if (claim === 'busy') return void res.status(409).json({ message: 'The first press is still being handled.' });
    if (claim !== 'claimed') return void res.status(claim.status).json(claim.body);
  }
  const { vehicleId = '', title = '', notes = '', preferredDay = '', booking = false } = req.body as { vehicleId?: string; title?: string; notes?: string; preferredDay?: string; booking?: boolean };
  const problems: { field: string; message: string }[] = [];
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(vehicleId))) problems.push({ field: 'vehicleId', message: 'Choose the vehicle this is for.' });
  if (String(title).trim().length < 2) problems.push({ field: 'title', message: 'Say what needs doing, in a few words.' });
  if (String(notes).length > 500) problems.push({ field: 'notes', message: 'Keep the notes under 500 characters.' });
  const day = String(preferredDay ?? '').trim();
  if (booking === true) {
    const why = await dayProblem(tenant(req), day);
    if (why) problems.push({ field: 'preferredDay', message: why });
  } else if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) problems.push({ field: 'preferredDay', message: 'Use a date such as 2026-12-21.' });
  let out: { status: number; body: unknown };
  if (problems.length > 0) out = { status: 422, body: { problems } };
  else {
    const request: ServiceRequest = { id: `r${randomUUID().replaceAll('-', '').slice(0, 12)}`, tenant: tenant(req), vehicleId: String(vehicleId), title: String(title).trim(), notes: String(notes), status: booking === true ? 'scheduled' : 'requested', ...(day && { preferredDay: day }), ...(booking === true && { scheduledFor: day }), requestedOn: new Date().toISOString().slice(0, 10), requestedBy: req.header('x-garage-sub') ?? '', estimatedDays: 2 };
    let added: Awaited<ReturnType<typeof addRequest>>;
    try {
      added = await addRequest(request);
    } catch (error) {
      if (key) await releaseKey(tenant(req), key);
      throw error;
    }
    // Two bookings at once for the last place: the database's own count decides, and one is told the day is full.
    out = added === 'day-full' ? { status: 422, body: { problems: [{ field: 'preferredDay', message: 'That day is full. Pick another.' }] } } : { status: 201, body: { request } };
  }
  // Only what worked is remembered. A refusal changed nothing, so the form may be sent again, corrected, with the same key.
  if (key) await (out.status < 400 ? finishKey(tenant(req), key, hash, out.status, out.body) : releaseKey(tenant(req), key));
  res.status(out.status).json(out.body);
}));

// ---- the week in the workshop, for whoever manages upkeep ----
const manages = needs('upkeep:manage');
/** The most jobs one week can hold: every half day of every bay. */
const MOST = SLOTS * BAYS.length;
/** A week as a page shows it: its jobs with their requests, and what still waits to be planned in any week. */
async function weekOf(tenantId: string, week: string) {
  const [{ version, jobs }, open] = await Promise.all([weekPlan(tenantId, week), openRequests(tenantId)]);
  const byId = new Map(open.map((r) => [r.id, r]));
  return { week, version, bays: BAYS, jobs: jobs.flatMap(({ requestId, ...at }) => (byId.has(requestId) ? [{ request: byId.get(requestId)!, ...at }] : [])), waiting: open.filter((r) => !r.plannedWeek).slice(0, 50) };
}
/** Checks a plan and saves it. A request planned in another week, or not this business's, cannot be in it. */
async function plan(tenantId: string, week: string, version: number, jobs: PlannedJob[]) {
  const [before, open] = await Promise.all([weekPlan(tenantId, week), openRequests(tenantId)]);
  if (before.version !== version) return { stale: true as const };
  const may = open.filter((r) => !r.plannedWeek || r.plannedWeek === week);
  const problems = planProblems(jobs, new Map(may.map((r) => [r.id, r.vehicleId])));
  if (problems.length > 0) return { problems };
  const [was, is] = [new Set(before.jobs.map((j) => j.requestId)), new Set(jobs.map((j) => j.requestId))];
  const saved = await saveWeek(tenantId, week, version, jobs, may.filter((r) => is.has(r.id) && !was.has(r.id)), may.filter((r) => was.has(r.id) && !is.has(r.id)));
  return saved === 'stale' ? { stale: true as const } : {};
}
const CHANGED = 'Someone else changed this week. Load it again.';

app.post('/workshop/jobs', manages, wrap(async (req, res) => {
  const { requestId = '', day = '', half = HALVES[0], bay = 0, length = 0 } = (req.body ?? {}) as { requestId?: string; day?: string; half?: string; bay?: number; length?: number };
  const start = slotOf(String(day), String(half));
  const problems = [
    ...(requestId ? [] : [{ field: 'requestId', message: 'Choose the job to plan.' }]),
    ...(start === undefined ? [{ field: 'day', message: 'Pick a day from Monday to Friday.' }] : []),
    ...(BAYS.some((b) => b.id === bay) ? [] : [{ field: 'bay', message: 'Choose a bay.' }]),
    ...(Number.isInteger(length) && length >= 1 && length <= SLOTS ? [] : [{ field: 'length', message: `Say how many half days it takes, from 1 to ${SLOTS}.` }]),
  ];
  if (problems.length > 0) return void res.status(422).json({ problems });
  const week = mondayOf(String(day))!;
  const now = await weekPlan(tenant(req), week);
  const job: PlannedJob = { requestId: String(requestId), bay, start: start!, length };
  const out = await plan(tenant(req), week, now.version, [...now.jobs, job]);
  if (out.stale) return void res.status(409).json({ message: CHANGED });
  // The form has a box for each part of the job, so a clash is said at the bay.
  if (out.problems) return void res.status(422).json({ problems: out.problems.map((p) => ({ field: /not one of yours|twice/.test(p.message) ? 'requestId' : /fit/.test(p.message) ? 'length' : 'bay', message: p.message })) });
  res.json({ job: { bay, start, length } });
}));
app.get('/workshop/:week', manages, wrap(async (req, res) => {
  const week = String(req.params.week);
  if (mondayOf(week) !== week) return void res.status(400).json({ message: 'A week is named by its Monday, such as 2026-12-21.' });
  res.json(await weekOf(tenant(req), week));
}));
app.put('/workshop/:week', manages, wrap(async (req, res) => {
  const week = String(req.params.week);
  const { version, jobs } = (req.body ?? {}) as { version?: number; jobs?: PlannedJob[] };
  if (mondayOf(week) !== week || !Number.isInteger(version) || !Array.isArray(jobs) || jobs.length > MOST) return void res.status(400).json({ message: 'Send the version the plan started from, and its jobs. A week is named by its Monday.' });
  const out = await plan(tenant(req), week, version!, jobs.map((j) => ({ requestId: String(j?.requestId), bay: Number(j?.bay), start: Number(j?.start), length: Number(j?.length) })));
  if (out.stale) return void res.status(409).json({ message: CHANGED });
  if (out.problems) return void res.status(422).json({ problems: out.problems });
  res.json(await weekOf(tenant(req), week));
}));

// A failed query answers 500 with no details; the log has them.
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(JSON.stringify({ level: 'error', service: 'upkeep-service', message: error instanceof Error ? error.message : String(error) }));
  res.status(500).json({ message: 'Something went wrong.' });
});

if (process.env.NODE_ENV !== 'test') {
  await migrate();
  app.listen(port, '0.0.0.0', () => console.log(JSON.stringify({ level: 'info', service: 'upkeep-service', message: 'listening', port })));
}
