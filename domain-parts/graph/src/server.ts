import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'graphql';
import { callBackend, requirePermission, startSubgraph, type BaseContext } from '@garage/subgraph-kit';

const service = process.env.PARTS_SERVICE_URL ?? 'http://parts-service:5710';
// A shared secret has no default: the code is public. The local stack's deploy/compose.yml sets one.
const secret = process.env.INTERNAL_SECRET ?? '';
if (!secret) throw new Error('INTERNAL_SECRET is not set. Give this service the secret it shares with the services that call it.');
const typeDefs = parse(readFileSync(join(process.cwd(), 'graph', 'schema.graphql'), 'utf8'));

/** Calls this team's service for the signed-in person: their business, who they are, and their permissions. */
async function ask<T>(ctx: BaseContext, path: string, query: Record<string, string | number | undefined>): Promise<T> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') params.set(k, String(v));
  const out = await callBackend<T>(`${service}${path}?${params}`, {
    tenant: ctx.principal.tenant,
    trace: ctx.traceparent,
    headers: { 'x-garage-internal': secret, 'x-garage-sub': ctx.principal.sub, 'x-garage-permissions': ctx.principal.permissions.join(',') },
  });
  if (!out.ok) throw new Error(out.message);
  return out.data;
}

await startSubgraph<BaseContext>({
  name: 'parts-graph',
  // The token the gateway makes for this subgraph; the name it is registered under.
  audience: 'garage:parts',
  port: Number(process.env.PORT ?? 5700),
  typeDefs,
  ready: async () => (await fetch(`${service}/health`)).ok,
  resolvers: {
    Query: {
      items: async (_: unknown, a: { first: number; after?: string }, ctx: BaseContext) => {
        requirePermission(ctx, 'parts:read');
        return ask(ctx, '/items', { first: Math.min(Math.max(a.first, 1), 50), after: a.after });
      },
    },
  },
});
