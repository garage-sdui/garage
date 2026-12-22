import { tracingMiddleware } from '@garage/subgraph-kit';
import express from 'express';

const port = Number(process.env.PORT ?? __SERVICE_PORT__);
// A shared secret has no default: the code is public. The local stack's deploy/compose.yml sets one.
const secret = process.env.INTERNAL_SECRET ?? '';
if (!secret) throw new Error('INTERNAL_SECRET is not set. Give this service the secret it shares with the services that call it.');
// Made-up data, apart by business. Replace it with your real service.
const items = [{ id: '1', tenant: 'northside', name: 'First item' }, { id: '2', tenant: 'northside', name: 'Second item' }, { id: '3', tenant: 'harbor', name: 'Harbor item' }];

export const app = express();
// A span for each call and the trace id in the log line, so this service's part of a trace can be found.
app.use(tracingMiddleware('__name__-service', { log: true }));
app.get('/health', (_req, res) => void res.json({ ok: true }));
app.use((req, res, next) => (req.header('x-garage-internal') === secret && req.header('x-garage-tenant') ? next() : void res.status(401).json({ message: 'Not allowed.' })));
/** The person's permissions, as the subgraph passed them on. The service checks them again (AGENTS.md). */
const needs = (permission: string): express.RequestHandler => (req, res, next) => {
  const held = (req.header('x-garage-permissions') ?? '').split(',').map((p) => p.trim());
  if (!held.includes(permission)) return void res.status(403).json({ message: `That needs the permission ${permission}.` });
  next();
};
/** A whole number from the query, kept between low and high. */
const between = (value: unknown, fallback: number, low: number, high: number) => Math.min(high, Math.max(low, Math.trunc(Number(value ?? fallback)) || fallback));

app.get('/items', needs('__name__:read'), (req, res) => {
  const mine = items.filter((i) => i.tenant === req.header('x-garage-tenant'));
  const start = between(req.query.after, 0, 0, mine.length);
  const rows = mine.slice(start, start + between(req.query.first, 20, 1, 50));
  res.json({ rows, next: start + rows.length < mine.length ? String(start + rows.length) : null });
});
if (process.env.NODE_ENV !== 'test') app.listen(port, '0.0.0.0', () => console.log(JSON.stringify({ level: 'info', service: '__name__-service', message: 'listening', port })));
