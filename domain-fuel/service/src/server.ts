import { tracingMiddleware } from '@garage/subgraph-kit';
import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { odometerProblem, readLog, summarize, totalOf, type FuelLog } from './rules.js';
import { stationsNear } from './stations.js';
import { addLog, claimKey, dropDraft, finishKey, logsOf, logsOfVehicle, migrate, readDraft, releaseKey, saveDraft } from './store.js';

const port = Number(process.env.PORT ?? 5810);
// A shared secret has no default: the code is public. The local stack's deploy/compose.yml sets one.
const secret = process.env.INTERNAL_SECRET ?? '';
if (!secret) throw new Error('INTERNAL_SECRET is not set. Give this service the secret it shares with the services that call it.');

export const app = express();
app.disable('x-powered-by');
app.use(tracingMiddleware('fuel-service', { log: true }));
app.use(express.json({ limit: '20kb' }));
app.get('/health', (_req, res) => void res.json({ ok: true, service: 'fuel-service' }));
app.use((req, res, next) => {
  if (req.header('x-garage-internal') !== secret || !req.header('x-garage-tenant') || !req.header('x-garage-sub')) return void res.status(401).json({ message: 'Not allowed.' });
  next();
});
const tenant = (req: express.Request) => req.header('x-garage-tenant')!;
const person = (req: express.Request) => req.header('x-garage-sub')!;
/** The person's permissions, as the graph passed them on. The service checks them again (AGENTS.md). */
const permissions = (req: express.Request) => new Set((req.header('x-garage-permissions') ?? '').split(',').map((p) => p.trim()).filter(Boolean));
const needs = (permission: string): express.RequestHandler => (req, res, next) => {
  if (!permissions(req).has(permission)) return void res.status(403).json({ message: `That needs the permission ${permission}.` });
  next();
};
/** Whoever manages fuel sees every fill-up of the business, and what it cost. Anyone else sees the ones they logged. */
const manages = (req: express.Request) => permissions(req).has('fuel:manage');
const visible = (req: express.Request, logs: FuelLog[]) => (manages(req) ? logs : logs.filter((l) => l.loggedBy === person(req)));
/** A whole number from the query, kept between low and high. */
const between = (value: unknown, fallback: number, low: number, high: number) => Math.min(high, Math.max(low, Math.trunc(Number(value ?? fallback)) || fallback));
/** The most vehicles one call may ask about. */
const MANY = 50;
/** Passes a failed query on to the error handler instead of leaving the request hanging. */
const wrap = (fn: (req: express.Request, res: express.Response) => Promise<unknown>): express.RequestHandler => (req, res, next) => void fn(req, res).catch(next);

app.get('/stations', needs('fuel:log'), wrap(async (req, res) => {
  const { lat, lng } = req.query;
  const [y, x] = [Number(lat), Number(lng)];
  if (!lat || !lng || !(Math.abs(y) <= 90) || !(Math.abs(x) <= 180)) return void res.status(400).json({ message: 'Say where to look: lat and lng.' });
  res.json(await stationsNear(y, x, between(req.query.miles, 3, 1, 10)));
}));

app.get('/logs', needs('fuel:read'), wrap(async (req, res) => {
  const vehicleId = String(req.query.vehicleId ?? '');
  const rows = visible(req, await (vehicleId ? logsOfVehicle(tenant(req), vehicleId) : logsOf(tenant(req))));
  const start = between(req.query.after, 0, 0, rows.length);
  const end = start + between(req.query.first, 20, 1, 50);
  res.json({ rows: rows.slice(start, end), next: end < rows.length ? String(end) : null });
}));

/** The fill-ups of several vehicles, in the order asked, with each vehicle's totals for whoever manages fuel. */
app.get('/logs/by-vehicle', needs('fuel:read'), wrap(async (req, res) => {
  const ids = String(req.query.ids ?? '').split(',').filter(Boolean);
  if (ids.length > MANY) return void res.status(400).json({ message: `Ask for at most ${MANY} vehicles.` });
  const first = between(req.query.first, 20, 1, 50);
  res.json({ vehicles: await Promise.all(ids.map(async (vehicleId) => {
    const all = await logsOfVehicle(tenant(req), vehicleId);
    return { vehicleId, rows: visible(req, all).slice(0, first), summary: manages(req) ? summarize(all) : null };
  })) });
}));

app.post('/logs', needs('fuel:log'), wrap(async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const key = req.header('idempotency-key');
  const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  // A key belongs to one person: another's answer is never given back.
  const keyName = `${person(req)} ${key}`;
  if (key) {
    const claim = await claimKey(tenant(req), keyName, hash);
    if (claim === 'different') return void res.status(409).json({ message: 'That key was used with different values.' });
    if (claim === 'busy') return void res.status(409).json({ message: 'The first press is still being handled.' });
    if (claim !== 'claimed') return void res.status(claim.status).json(claim.body);
  }
  let out: { status: number; body: unknown };
  try {
    const { log, problems } = readLog(body);
    if (log) {
      const why = odometerProblem(log, await logsOfVehicle(tenant(req), log.vehicleId));
      if (why) problems.push(why);
    }
    if (!log || problems.length > 0) out = { status: 422, body: { problems } };
    else {
      const saved: FuelLog = { id: `f${randomUUID().replaceAll('-', '').slice(0, 12)}`, tenant: tenant(req), ...log, total: totalOf(log.gallons, log.pricePerGallon), loggedBy: person(req) };
      await addLog(saved);
      out = { status: 201, body: { log: saved } };
    }
  } catch (error) {
    if (key) await releaseKey(tenant(req), keyName);
    throw error;
  }
  // Only what worked is remembered. A refusal changed nothing, so the form may be sent again, corrected, with the same key.
  if (key) await (out.status < 400 ? finishKey(tenant(req), keyName, hash, out.status, out.body) : releaseKey(tenant(req), keyName));
  // What was begun is finished. A draft that could not be removed is not worth failing a fill-up that was saved.
  if (out.status < 400) await dropDraft(tenant(req), person(req)).catch(() => undefined);
  res.status(out.status).json(out.body);
}));

// ---- a fill-up begun and not sent yet: whatever was typed, right or wrong, for the same person only ----
const DRAFT = ['vehicleId', 'stationId', 'stationName', 'lat', 'lng', 'filledOn', 'odometer', 'gallons', 'pricePerGallon', 'grade', 'full', 'step'];
app.get('/draft', needs('fuel:log'), wrap(async (req, res) => void res.json({ draft: (await readDraft(tenant(req), person(req))) ?? null })));
app.put('/draft', needs('fuel:log'), wrap(async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const draft = Object.fromEntries(DRAFT.flatMap((k) => (['string', 'number', 'boolean'].includes(typeof body[k]) ? [[k, typeof body[k] === 'string' ? (body[k] as string).slice(0, 120) : body[k]]] : [])));
  await saveDraft(tenant(req), person(req), draft);
  res.json({ draft });
}));
app.delete('/draft', needs('fuel:log'), wrap(async (req, res) => {
  await dropDraft(tenant(req), person(req));
  res.json({ draft: null });
}));

// A failed query answers 500 with no details; the log has them.
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(JSON.stringify({ level: 'error', service: 'fuel-service', message: error instanceof Error ? error.message : String(error) }));
  res.status(500).json({ message: 'Something went wrong.' });
});

if (process.env.NODE_ENV !== 'test') {
  await migrate();
  app.listen(port, '0.0.0.0', () => console.log(JSON.stringify({ level: 'info', service: 'fuel-service', message: 'listening', port })));
}
