import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'graphql';
import { callBackend, requirePermission, startSubgraph, type BaseContext } from '@garage/subgraph-kit';
import { createBatches } from './batches.js';

const service = process.env.FUEL_SERVICE_URL ?? 'http://fuel-service:5810';
// A shared secret has no default: the code is public. The local stack's deploy/compose.yml sets one.
const secret = process.env.INTERNAL_SECRET ?? '';
if (!secret) throw new Error('INTERNAL_SECRET is not set. Give this service the secret it shares with the services that call it.');
const typeDefs = parse(readFileSync(join(process.cwd(), 'graph', 'schema.graphql'), 'utf8'));

interface Problem { field: string; message: string }
interface Ctx extends BaseContext {
  batches: ReturnType<typeof createBatches>;
  /** Calls this team's service for the signed-in person: their business, who they are, and their permissions. */
  call<T>(path: string, init?: { method?: string; body?: unknown; key?: string }): Promise<T>;
}
const extend = (base: BaseContext): Omit<Ctx, keyof BaseContext> => {
  const call: Ctx['call'] = async <T>(path: string, init: { method?: string; body?: unknown; key?: string } = {}) => {
    const answer = await callBackend<T>(`${service}${path}`, { ...init, tenant: base.principal.tenant, trace: base.traceparent, headers: { 'x-garage-internal': secret, 'x-garage-sub': base.principal.sub, 'x-garage-permissions': base.principal.permissions.join(','), ...(init.key && { 'idempotency-key': init.key }) } });
    if (answer.ok) return answer.data;
    if (answer.status === 422 && answer.problems) return { problems: answer.problems } as T;
    throw new Error(answer.message);
  };
  return { call, batches: createBatches(call) };
};
const qs = (o: Record<string, unknown>) => new URLSearchParams(Object.entries(o).flatMap(([k, v]) => (v === undefined || v === null || v === '' ? [] : [[k, String(v)]]))).toString();
const size = (first: number) => Math.min(Math.max(first, 1), 50);

await startSubgraph<Ctx>({
  name: 'fuel-graph',
  // The token the gateway makes for this subgraph; the name it is registered under.
  audience: 'garage:fuel',
  port: Number(process.env.PORT ?? 5800),
  typeDefs,
  extend,
  ready: async () => (await fetch(`${service}/health`)).ok,
  resolvers: {
    Query: {
      fuelStations: (_: unknown, a: { lat: number; lng: number; miles?: number }, ctx: Ctx) => {
        requirePermission(ctx, 'fuel:log');
        return ctx.call(`/stations?${qs(a)}`);
      },
      fuelLogs: (_: unknown, a: { vehicleId?: string; first: number; after?: string }, ctx: Ctx) => {
        requirePermission(ctx, 'fuel:read');
        return ctx.call(`/logs?${qs({ ...a, first: size(a.first) })}`);
      },
      fuelDraft: async (_: unknown, __: unknown, ctx: Ctx) => {
        requirePermission(ctx, 'fuel:log');
        return (await ctx.call<{ draft: unknown }>('/draft')).draft;
      },
    },
    Mutation: {
      logFuel: async (_: unknown, a: { input: Record<string, unknown> }, ctx: Ctx) => {
        requirePermission(ctx, 'fuel:log');
        const out = await ctx.call<{ log?: unknown; problems?: Problem[] }>('/logs', { method: 'POST', body: a.input, key: ctx.idempotencyKey });
        return { log: out.log ?? null, problems: out.problems ?? [] };
      },
      saveFuelDraft: async (_: unknown, a: { input: Record<string, unknown> }, ctx: Ctx) => {
        requirePermission(ctx, 'fuel:log');
        return (await ctx.call<{ draft: unknown }>('/draft', { method: 'PUT', body: a.input })).draft;
      },
      discardFuelDraft: async (_: unknown, __: unknown, ctx: Ctx) => {
        requirePermission(ctx, 'fuel:log');
        await ctx.call('/draft', { method: 'DELETE' });
        return true;
      },
    },
    // Only the id is known here. The router asks the vehicles team for the rest.
    FuelLog: { vehicle: (log: { vehicleId: string }) => ({ __typename: 'Vehicle', id: log.vehicleId }) },
    Vehicle: {
      __resolveReference: (ref: { id: string }) => ref,
      fuelLogs: (v: { id: string }, a: { first: number }, ctx: Ctx) => {
        requirePermission(ctx, 'fuel:read');
        return ctx.batches.logsOf(v.id, size(a.first));
      },
      fuelSummary: (v: { id: string }, _: unknown, ctx: Ctx) => {
        requirePermission(ctx, 'fuel:read');
        return ctx.batches.summaryOf(v.id);
      },
    },
  },
});
