import { ApolloServer, type ApolloServerOptions } from '@apollo/server';
import { ApolloServerPluginInlineTraceDisabled } from '@apollo/server/plugin/disabled';
import { expressMiddleware } from '@as-integrations/express5';
import { buildSubgraphSchema } from '@apollo/subgraph';
import express, { type Request, type Response, type NextFunction } from 'express';
import { GraphQLError, type DocumentNode } from 'graphql';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { debugHttp } from './debug.js';
import { startClientSpan, tracingMiddleware } from './tracing.js';
import pino, { type Logger } from 'pino';

/** Who is asking, from a token the gateway checked and this service checks again. */
export interface Principal {
  sub: string;
  name: string;
  tenant: string;
  role: string;
  permissions: string[];
  /** The module this person may publish for: a module id, or * for the platform team. */
  ns: string;
}

export interface BaseContext {
  requestId: string;
  principal: Principal;
  token: string;
  log: Logger;
  /** Set when the screen service made this call for a screen's own query: it must not load screens. */
  inner: boolean;
  /** The W3C trace header of this call's span, to pass to whatever it calls next (callBackend's `trace`). */
  traceparent?: string | undefined;
  traceId?: string | undefined;
  /** From the Idempotency-Key header: the same key twice must change things once. */
  idempotencyKey?: string | undefined;
}

export const forbid = (message = 'You are not allowed to do that.') => new GraphQLError(message, { extensions: { code: 'FORBIDDEN' } });
export const notSignedIn = () => new GraphQLError('Sign in first.', { extensions: { code: 'SIGN_IN_REQUIRED' } });
export const requirePermission = (ctx: { principal: Principal }, permission: string) => {
  if (!ctx.principal.permissions.includes(permission)) throw forbid(`This needs the permission ${permission}.`);
};
export const has = (ctx: { principal: Principal }, permission: string) => ctx.principal.permissions.includes(permission);

export interface SubgraphOptions<Ctx extends BaseContext> {
  name: string;
  port: number;
  typeDefs: DocumentNode;
  resolvers: Record<string, unknown>;
  /** Adds to the context, such as a backend client. */
  extend?: (base: BaseContext) => Omit<Ctx, keyof BaseContext>;
  /** What /ready checks: the service can do its work. */
  ready?: () => Promise<boolean>;
  jwksUrl?: string;
  issuer?: string;
  /** Who the token is for. A team's subgraph takes the token made for it alone: `garage:<name>`. The platform's own takes the person's token, `garage`. */
  audience?: string;
  host?: string;
  logger?: Logger;
}

export function createLogger(name: string): Logger {
  // Tokens, cookies and form values never go in logs.
  return pino({ name, redact: ['req.headers.authorization', 'token', '*.token', 'authorization'] });
}

/** Reads a verified principal from claims. */
export function principalFrom(payload: Record<string, unknown>): Principal {
  return {
    sub: String(payload.sub ?? ''),
    name: String(payload.name ?? ''),
    tenant: String(payload.tenant ?? ''),
    role: String(payload.role ?? ''),
    permissions: Array.isArray(payload.permissions) ? payload.permissions.map(String) : [],
    ns: String(payload.ns ?? ''),
  };
}

export function tokenVerifier(jwksUrl: string, issuer = 'garage-identity', audience = 'garage') {
  const keys = createRemoteJWKSet(new URL(jwksUrl), { cooldownDuration: 2000, cacheMaxAge: 60_000 });
  return async (token: string) => {
    const { payload } = await jwtVerify(token, keys, { issuer, audience });
    return principalFrom(payload as Record<string, unknown>);
  };
}

/**
 * One Apollo Server subgraph on Express: a health check, a ready check, a request id on every call,
 * tokens checked again, and logs without secrets. A team adds only its schema and resolvers.
 */
export async function startSubgraph<Ctx extends BaseContext = BaseContext>(options: SubgraphOptions<Ctx>): Promise<{ app: express.Express; server: Server; apollo: ApolloServer<Ctx>; log: Logger }> {
  const log = options.logger ?? createLogger(options.name);
  // `orders-graph` is the subgraph `orders`: its token is made for `garage:orders`.
  const audience = options.audience ?? `garage:${options.name.replace(/-graph$/, '')}`;
  const verify = tokenVerifier(options.jwksUrl ?? process.env.IDENTITY_JWKS_URL ?? 'http://identity:5430/jwks.json', options.issuer, audience);
  const app = express();
  app.disable('x-powered-by');

  app.use((req: Request, res: Response, next: NextFunction) => {
    // The id is made here. One sent by a caller is only logged.
    const id = randomUUID();
    (req as Request & { id: string }).id = id;
    res.setHeader('x-request-id', id);
    const sent = req.header('x-request-id');
    if (sent) log.debug({ id, sent }, 'caller sent a request id');
    next();
  });
  app.use(tracingMiddleware(options.name));
  app.get('/health', (_req, res) => void res.json({ ok: true, service: options.name }));
  app.get('/ready', async (_req, res) => {
    const ok = options.ready ? await options.ready().catch(() => false) : true;
    res.status(ok ? 200 : 503).json({ ok, service: options.name });
  });

  const apollo = new ApolloServer<Ctx>({
    schema: buildSubgraphSchema([{ typeDefs: options.typeDefs, resolvers: options.resolvers as never }]),
    introspection: false,
    plugins: [ApolloServerPluginInlineTraceDisabled()],
    includeStacktraceInErrorResponses: false,
    csrfPrevention: false,
  } satisfies ApolloServerOptions<Ctx>);
  await apollo.start();

  app.use(
    '/graphql',
    express.json({ limit: '1mb' }),
    expressMiddleware(apollo, {
      context: async ({ req }) => {
        const header = req.header('authorization') ?? '';
        const token = header.startsWith('Bearer ') ? header.slice(7) : '';
        if (!token) throw notSignedIn();
        let principal: Principal;
        try {
          principal = await verify(token);
        } catch {
          throw notSignedIn();
        }
        const base: BaseContext = { requestId: (req as Request & { id: string }).id, principal, token, log: log.child({ requestId: (req as Request & { id: string }).id, traceId: (req as Request).trace?.traceId, sub: principal.sub }), inner: req.header('x-garage-inner') !== undefined, idempotencyKey: req.header('idempotency-key'), traceparent: (req as Request).trace?.traceparent, traceId: (req as Request).trace?.traceId };
        return { ...base, ...(options.extend?.(base) ?? {}) } as Ctx;
      },
    }),
  );

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(options.port, options.host ?? '0.0.0.0', () => resolve(s));
  });
  log.info({ port: options.port }, `${options.name} listening`);
  return { app, server, apollo, log };
}

/** Calls a backend with a time limit. A slow backend is an answer, not a hang. */
export async function callBackend<T>(url: string, init: { method?: string; body?: unknown; token?: string; tenant?: string; headers?: Record<string, string>; timeoutMs?: number; trace?: string | undefined } = {}): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string; problems?: { field: string; message: string }[] }> {
  // A span for this call, a child of the caller's; the header carries it to the service.
  const started = Date.now();
  const client = init.trace ? startClientSpan(`${init.method ?? 'GET'} ${new URL(url).pathname.replace(/\/[^/]*\d[^/]*/g, '/:id')}`, init.trace, { 'http.url': new URL(url).origin }) : undefined;
  let ended = false;
  try {
    const response = await fetch(url, {
      method: init.method ?? 'GET',
      headers: { 'content-type': 'application/json', ...(init.tenant && { 'x-garage-tenant': init.tenant }), ...(init.token && { authorization: `Bearer ${init.token}` }), ...(client && { traceparent: client.traceparent }), ...init.headers },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
      signal: AbortSignal.timeout(init.timeoutMs ?? 4000),
    });
    const text = await response.text();
    client?.end(response.status >= 500 ? new Error(`HTTP ${response.status}`) : undefined, { 'http.status_code': response.status });
    ended = true;
    const json = text ? (JSON.parse(text) as unknown) : undefined;
    debugHttp({ route: 'subgraph → service', method: init.method ?? 'GET', path: new URL(url).pathname + new URL(url).search, status: response.status, ms: Date.now() - started, request: init.body, answer: json, traceId: client?.traceId });
    if (!response.ok) {
      const body = (json ?? {}) as { message?: string; problems?: { field: string; message: string }[] };
      return { ok: false, status: response.status, message: body.message ?? `The service answered ${response.status}`, ...(body.problems ? { problems: body.problems } : {}) };
    }
    return { ok: true, data: json as T };
  } catch (error) {
    // An answer that is not JSON fails after the span has ended; a span is ended once.
    if (!ended) client?.end(error);
    return { ok: false, status: 503, message: error instanceof Error ? error.message : 'The service did not answer' };
  }
}

export { buildSubgraphSchema };

export * from './tracing.js';
export * from './contract.js';
export * from './debug.js';
