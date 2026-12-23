import express from 'express';
import { GraphQLError, GraphQLScalarType, valueFromASTUntyped } from 'graphql';
import { backendFromEnv, dropPreview, previewBackend, Registry, type EnvName } from '@garage/registry';
import { createLogger, startSubgraph, tokenVerifier, type BaseContext } from '@garage/subgraph-kit';
import { buildScreen, checkContextFor, type ClientCtx, type Deps } from './build.js';
import { navigationFor, runAction, runLookup, type LookupInput, type RunActionInput } from './actions.js';
import { trace } from '@opentelemetry/api';
import { createFlags } from './flags.js';
import { createRemoteGraph } from './graph.js';
import { screensBrokenBy } from './impact.js';
import { createOwnerLookup, createRateLimit, ownerFields, readClientError } from './owner.js';
import { registryApi } from './registry-api.js';
import { sdl, typeDefs } from './schema.js';

const log = createLogger('screen-service');
const port = Number(process.env.PORT ?? 5410);
const jwksUrl = process.env.IDENTITY_JWKS_URL ?? 'http://identity:5430/jwks.json';
// A shared secret has no default: the code is public. The local stack's deploy/compose.yml sets one.
const teamSecret = process.env.TEAM_SECRET ?? '';
if (!teamSecret) throw new Error('TEAM_SECRET is not set. Give this service the secret it shares with the services that call it.');

const backend = await backendFromEnv();
let deps: Deps;
const ENVS: EnvName[] = ['local', 'dev', 'staging', 'prod'];
/** Which environment this is. Production takes releases only. Unset means a developer's own machine. */
const env = (process.env.GARAGE_ENV ?? 'local') as EnvName;
if (!ENVS.includes(env)) throw new Error(`GARAGE_ENV is one of ${ENVS.join(', ')}, not "${env}".`);
const registry = new Registry(backend, () => checkContextFor(deps)(), { env });
const graphUrl = process.env.GRAPH_URL ?? 'http://subgraphs:5405';
const identityUrl = process.env.IDENTITY_URL ?? 'http://identity:5430';
const graphCache = createRemoteGraph(graphUrl);
const flags = await createFlags(process.env.FLAGS_URL, log);
deps = { registry, env, previewRegistry: (space) => new Registry(previewBackend(backend, space), () => checkContextFor(deps)(), { env }), dropPreview: (space) => dropPreview(backend, space), graphs: graphCache, flags, gatewayUrl: process.env.GATEWAY_URL ?? 'http://gateway:5400/graphql', graphUrl };

const ownerOf = createOwnerLookup(registry);
const mayReport = createRateLimit(30);
/** Marks the current trace with who owns the screen, so each team can search its own errors. */
const markOwner = (fields: Record<string, string>) => trace.getActiveSpan()?.setAttributes(fields);

const JSONScalar = new GraphQLScalarType({ name: 'JSON', serialize: (v) => v, parseValue: (v) => v, parseLiteral: (ast, variables) => valueFromASTUntyped(ast, variables) });
const who = (ctx: BaseContext) => ({ principal: ctx.principal, token: ctx.token, requestId: ctx.requestId, traceparent: ctx.traceparent });
const reject = (ctx: BaseContext) => {
  if (ctx.inner) throw new GraphQLError("A screen's own query cannot load screens.", { extensions: { code: 'FORBIDDEN' } });
};

const { app } = await startSubgraph({
  name: 'screen-service',
  // The screen service acts for the person, so it takes the person's own token.
  audience: 'garage',
  port,
  typeDefs,
  jwksUrl,
  ready: async () => (await registry.list(), true),
  resolvers: {
    JSON: JSONScalar,
    Query: {
      lookup: async (_: unknown, args: { input: LookupInput; ctx: ClientCtx }, ctx: BaseContext) => {
        reject(ctx);
        return runLookup(deps, args.input, who(ctx), args.ctx);
      },
      screen: async (_: unknown, args: { id: string; params?: Record<string, unknown>; ctx: ClientCtx }, ctx: BaseContext) => {
        reject(ctx);
        try {
          const built = await buildScreen(deps, args.id, args.params, who(ctx), args.ctx);
          ctx.log.info({ screen: args.id, version: built.version, ms: (built.info as { ms: number }).ms }, 'screen built');
          return built;
        } catch (error) {
          // A person who may not see a page, or a page that is not there, is not a fault. Anything else belongs to the team that owns the screen.
          const code = error instanceof GraphQLError ? String(error.extensions?.code ?? '') : '';
          if (!['NOT_FOUND', 'FORBIDDEN', 'SIGN_IN_REQUIRED', 'UPDATE_REQUIRED', 'BAD_PARAMS'].includes(code)) {
            const fields = ownerFields(await ownerOf(args.id));
            markOwner(fields);
            ctx.log.error({ screen: args.id, ...fields, error: error instanceof Error ? error.message : String(error) }, 'screen failed');
          }
          throw error;
        }
      },
      navigation: async (_: unknown, args: { ctx: ClientCtx }, ctx: BaseContext) => navigationFor(deps, who(ctx), args.ctx),
      me: async (_: unknown, __: unknown, ctx: BaseContext) => ({ ...ctx.principal, business: null }),
    },
    Mutation: {
      runAction: async (_: unknown, args: { input: RunActionInput; ctx: ClientCtx }, ctx: BaseContext) => {
        reject(ctx);
        return runAction(deps, args.input, who(ctx), args.ctx);
      },
      reportClientError: async (_: unknown, args: { input: unknown; ctx: ClientCtx }, ctx: BaseContext) => {
        reject(ctx);
        if (!mayReport(ctx.principal.sub)) throw new GraphQLError('Too many reports. Try again in a minute.', { extensions: { code: 'RATE_LIMITED' } });
        let report;
        try {
          report = readClientError(args.input);
        } catch (error) {
          throw new GraphQLError(error instanceof Error ? error.message : 'The report is not valid.', { extensions: { code: 'BAD_REQUEST' } });
        }
        const fields = ownerFields(await ownerOf(report.screen));
        markOwner(fields);
        ctx.log.warn({ screen: report.screen, ...(report.element && { element: report.element }), ...fields, client: args.ctx.app, platform: args.ctx.platform, message: report.message }, 'client error');
        return true;
      },
    },
  },
});

/** The subgraph registry asks, before it accepts a schema: would a screen that can still be shown break? */
const verify = tokenVerifier(jwksUrl);
app.post('/internal/graph-impact', express.json({ limit: '2mb' }), async (req, res) => {
  const who = await verify((req.header('authorization') ?? '').replace(/^Bearer /, '')).catch(() => undefined);
  if (!who) return void res.status(401).json({ message: 'Sign in first.' });
  if (who.ns !== '*') return void res.status(403).json({ message: 'Only the platform team may ask.' });
  try {
    res.json({ problems: await screensBrokenBy(registry, String(req.body?.sdl ?? '')) });
  } catch (error) {
    res.status(422).json({ message: error instanceof Error ? error.message : 'Could not check.' });
  }
});
app.use('/registry', registryApi(deps, registry, jwksUrl, log));

/**
 * The platform's own part of the graph (screen, navigation, runAction) is published like any team's, to the
 * subgraph registry. It is tried again until the registry answers, because the two services start together.
 */
async function registerOwnSubgraph(): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const token = await fetch(`${identityUrl}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'team-platform', secret: teamSecret }) }).then((r) => r.json() as Promise<{ token: string }>);
      const response = await fetch(`${graphUrl}/registry/graph/platform`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${token.token}` }, body: JSON.stringify({ sdl, url: process.env.SELF_URL ?? 'http://screens:5410/graphql' }), signal: AbortSignal.timeout(20_000) });
      if (response.ok) return void log.info('platform subgraph published');
      log.warn({ status: response.status, body: (await response.text()).slice(0, 300) }, 'platform subgraph not accepted yet');
    } catch (error) {
      log.warn({ attempt, error: error instanceof Error ? error.message : String(error) }, 'subgraph registry not reachable yet');
    }
    await new Promise((r) => setTimeout(r, Math.min(2000 * attempt, 10_000)));
  }
}
// Only the environment that serves the graph publishes the platform's part of it (staging and production here share that graph).
if (process.env.REGISTER_SUBGRAPH !== 'false') void registerOwnSubgraph();
log.info('screen-service ready');
