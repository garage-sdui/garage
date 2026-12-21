import { buildSchema, type GraphQLSchema } from 'graphql';

/** The joined graph, as the subgraph registry (the graph repo) publishes it. This service only reads it. */
export interface Composed {
  ok: boolean;
  errors: string[];
  publicSdl?: string;
  schema?: GraphQLSchema;
}

export interface GraphCache {
  current(): Promise<Composed>;
  forget(): void;
}

/**
 * The schema apps and screens see, fetched from the subgraph registry. The registry is asked for the graph's
 * version on every use (a very small answer), so a schema published a moment ago is already the one a screen is
 * checked against, and the schema is built again only when the version changed.
 * When the registry cannot be reached, the last schema stays in use; before there is one, screens are
 * saved without being checked against the graph, and the checks run again once the registry answers.
 */
export function createRemoteGraph(graphUrl: string, options: { maxAgeMs?: number; fetcher?: typeof fetch } = {}): GraphCache {
  const maxAge = options.maxAgeMs ?? 0;
  const get = options.fetcher ?? fetch;
  let cached: { version: string; composed: Composed; at: number } | undefined;
  return {
    async current() {
      if (cached && Date.now() - cached.at < maxAge) return cached.composed;
      try {
        const info = (await (await get(`${graphUrl}/graph-version`, { signal: AbortSignal.timeout(3000) })).json()) as { ok: boolean; version: string };
        if (cached && cached.version === info.version) {
          cached = { ...cached, at: Date.now() };
          return cached.composed;
        }
        if (!info.ok) return (cached = { version: info.version, at: Date.now(), composed: { ok: false, errors: ['The graph does not compose.'] } }).composed;
        const response = await get(`${graphUrl}/public.graphql`, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error(`The subgraph registry answered ${response.status}.`);
        const publicSdl = await response.text();
        cached = { version: info.version, at: Date.now(), composed: { ok: true, errors: [], publicSdl, schema: buildSchema(publicSdl) } };
      } catch (error) {
        if (cached) return cached.composed;
        return { ok: false, errors: [error instanceof Error ? error.message : String(error)] };
      }
      return cached.composed;
    },
    forget() {
      cached = undefined;
    },
  };
}
