import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'graphql';
import { callBackend, has, requirePermission, startSubgraph, type BaseContext } from '@garage/subgraph-kit';
import { createBatches, type Car } from './batches.js';
import { thisWeek, whenOf } from './words.js';

const service = process.env.UPKEEP_SERVICE_URL ?? 'http://upkeep-service:5610';
// A shared secret has no default: the code is public. The local stack's deploy/compose.yml sets one.
const secret = process.env.INTERNAL_SECRET ?? '';
if (!secret) throw new Error('INTERNAL_SECRET is not set. Give this service the secret it shares with the services that call it.');
const typeDefs = parse(readFileSync(join(process.cwd(), 'graph', 'schema.graphql'), 'utf8'));

interface Problem { field: string; message: string }
interface Week { week: string; version: number; bays: { id: number; name: string }[]; jobs: { request: { title: string }; bay: number; start: number; length: number }[]; waiting: unknown[] }
/** A week with the words a plain list shows. */
const withWords = (w: Week) => ({ ...w, jobs: w.jobs.map((j) => ({ ...j, title: j.request.title, bayName: w.bays.find((b) => b.id === j.bay)?.name ?? '', when: whenOf(w.week, j.start, j.length) })) });

interface Ctx extends BaseContext {
  batches: ReturnType<typeof createBatches>;
  call<T>(path: string, init?: { method?: string; body?: unknown; key?: string }): Promise<T>;
}
/** The service's answer when someone else changed the same thing first. */
class Stale extends Error {}
const extend = (base: BaseContext): Omit<Ctx, keyof BaseContext> => {
  const call: Ctx['call'] = async <T>(path: string, init: { method?: string; body?: unknown; key?: string } = {}) => {
    const answer = await callBackend<T>(`${service}${path}`, { ...init, tenant: base.principal.tenant, trace: base.traceparent, headers: { 'x-garage-internal': secret, 'x-garage-sub': base.principal.sub, 'x-garage-permissions': base.principal.permissions.join(','), ...(init.key && { 'idempotency-key': init.key }) } });
    if (!answer.ok) {
      if (answer.status === 422 && answer.problems) return { problems: answer.problems } as T;
      if (answer.status === 409) throw new Stale(answer.message);
      throw new Error(answer.message);
    }
    return answer.data;
  };
  return { call, batches: createBatches(call) };
};
const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

/** Whoever manages upkeep sees every request of the business. Anyone else sees the requests they made. */
const ownOnly = (ctx: Ctx) => !has(ctx, 'upkeep:manage');

await startSubgraph<Ctx>({
  name: 'upkeep-graph',
  // The token the gateway makes for this subgraph; the name it is registered under.
  audience: 'garage:upkeep',
  port: Number(process.env.PORT ?? 5600),
  typeDefs,
  extend,
  ready: async () => (await fetch(`${service}/health`)).ok,
  resolvers: {
    Query: {
      serviceRequests: (_: unknown, a: { status?: string; first: number; after?: string }, ctx: Ctx) => {
        requirePermission(ctx, 'upkeep:read');
        return ctx.call(`/requests${qs({ status: a.status, first: Math.min(a.first, 50), after: a.after, requestedBy: ownOnly(ctx) ? ctx.principal.sub : undefined })}`);
      },
      requestStats: async (_: unknown, __: unknown, ctx: Ctx) => {
        requirePermission(ctx, 'upkeep:read');
        // Counts across the whole business are for whoever manages upkeep; anyone else gets an empty list, not an error.
        if (ownOnly(ctx)) return [];
        return (await ctx.call<{ rows: unknown[] }>('/requests/stats')).rows;
      },
      workshopWeek: async (_: unknown, a: { week?: string }, ctx: Ctx) => {
        requirePermission(ctx, 'upkeep:manage');
        return withWords(await ctx.call<Week>(`/workshop/${encodeURIComponent(a.week ?? thisWeek())}`));
      },
      recallsFor: async (_: unknown, a: { make?: string; model?: string; year?: number; first?: number }, ctx: Ctx) => {
        requirePermission(ctx, 'upkeep:read');
        const out = await ctx.call<{ rows: { id: string }[]; recorded: boolean }>(`/recalls${qs({ make: a.make, model: a.model, year: a.year, first: a.first ?? 10 })}`);
        return out.rows.map((r) => ({ ...r, recorded: out.recorded }));
      },
    },
    Mutation: {
      requestService: async (_: unknown, a: { input: { vehicleId: string; title: string; notes?: string; preferredDay?: string } }, ctx: Ctx) => {
        requirePermission(ctx, 'upkeep:request');
        const out = await ctx.call<{ request?: unknown; problems?: { field: string; message: string }[] }>('/requests', { method: 'POST', body: a.input, key: ctx.idempotencyKey });
        return { request: out.request ?? null, problems: out.problems ?? [] };
      },
      saveWorkshopPlan: async (_: unknown, a: { input: { week: string; version: number; jobs: unknown[] } }, ctx: Ctx) => {
        requirePermission(ctx, 'upkeep:manage');
        const { week, ...body } = a.input;
        try {
          const out = await ctx.call<Week & { problems?: Problem[] }>(`/workshop/${encodeURIComponent(week)}`, { method: 'PUT', body });
          return out.problems ? { week: null, stale: false, problems: out.problems } : { week: withWords(out), stale: false, problems: [] };
        } catch (error) {
          if (error instanceof Stale) return { week: null, stale: true, problems: [] };
          throw error;
        }
      },
      planJob: async (_: unknown, a: { input: Record<string, unknown> }, ctx: Ctx) => {
        requirePermission(ctx, 'upkeep:manage');
        try {
          const out = await ctx.call<{ problems?: Problem[] }>('/workshop/jobs', { method: 'POST', body: a.input });
          return { planned: !out.problems, problems: out.problems ?? [] };
        } catch (error) {
          if (error instanceof Stale) return { planned: false, problems: [{ field: '_', message: error.message }] };
          throw error;
        }
      },
    },
    ServiceRequest: { vehicle: (r: { vehicleId: string }) => ({ id: r.vehicleId }) },
    Vehicle: {
      __resolveReference: (ref: { id: string }) => ref,
      // One call for all the vehicles in a list, not one each. The service decides whose requests this person may see.
      recalls: (v: Car, a: { first: number }, ctx: Ctx) => {
        requirePermission(ctx, 'upkeep:read');
        return ctx.batches.recallsOf(v, Math.min(a.first, 50));
      },
      serviceRequests: (v: { id: string }, a: { first: number }, ctx: Ctx) => {
        requirePermission(ctx, 'upkeep:read');
        return ctx.batches.requestsOf(v.id, Math.min(a.first, 50));
      },
    },
  },
});
