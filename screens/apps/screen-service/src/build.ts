import { GraphQLError } from 'graphql';
import {
  checkScreenFile, componentTable, finishLayout, hasFromList, missingEssential, moduleOf, pruneLayout, RENDERER_VERSION, specFor, type CheckContext, type FinishedLayout, type ModuleFile, type ProfileFile, type HasComponent, type ScreenFile,
} from '@garage/screen-schema';
import { PREVIEW_SPACE, pickVersion, type EnvName, type Registry, type ScreenVersion, type Viewer } from '@garage/registry';
import { debugGraphql, startClientSpan, type BaseContext } from '@garage/subgraph-kit';
import type { Flags } from './flags.js';
import type { GraphCache } from './graph.js';

export interface ClientCtx {
  app: string;
  platform: string;
  rendererVersion: string;
  appVersion?: string;
  locale?: string;
  timeZone?: string;
  /** A preview space to read screens from first (not honoured in production). */
  preview?: string | null;
  /** Every component the app contains, by full id. */
  components?: string[] | null;
}

export interface Deps {
  registry: Registry;
  /** Which environment this is. Production never reads a preview space. */
  env?: EnvName | undefined;
  /** The registry of one preview space: the same storage under its own prefix. */
  previewRegistry?: ((space: string) => Registry) | undefined;
  /** Removes everything in a preview space; returns how many items went. */
  dropPreview?: ((space: string) => Promise<number>) | undefined;
  graphs: GraphCache;
  flags: Flags;
  gatewayUrl: string;
  /** The subgraph registry, where the joined graph is published. */
  graphUrl: string;
}

const code = (message: string, code: string, extra: Record<string, unknown> = {}) => new GraphQLError(message, { extensions: { code, ...extra } });

/** The modules, and the names of the flags every module publishes. Used by checks and by requests. */
export async function worldOf(registry: Registry) {
  const modules = await registry.docs<ModuleFile>('module');
  return {
    modules: new Map(modules.map((m) => [m.id, m.body])),
    knownFlags: new Set(modules.flatMap((m) => m.body.flags)),
  };
}

/** What the registry checks on every save and publish. */
export const checkContextFor = (deps: Pick<Deps, 'registry' | 'graphs'>) => async (): Promise<CheckContext> => {
  const world = await worldOf(deps.registry);
  const composed = await deps.graphs.current();
  return { knownFlags: world.knownFlags, ...(composed.schema && { graph: composed.schema }) };
};

export async function profileFor(registry: Registry, app: string): Promise<ProfileFile> {
  const profile = (await registry.getDoc<ProfileFile>('profile', app))?.body;
  if (!profile) throw code(`There is no app profile "${app}".`, 'NOT_FOUND');
  return profile;
}

/** Is a module on for this app, this business and this flag state? */
export async function moduleOn(profile: ProfileFile, moduleId: string, tenant: string, isOn: (flag: string) => Promise<boolean>) {
  const entry = profile.modules.find((m) => m.id === moduleId);
  if (!entry || !entry.enabled) return false;
  if (entry.tenants && !entry.tenants.includes(tenant) && tenant !== 'platform') return false;
  if (entry.flag && !(await isOn(entry.flag))) return false;
  return true;
}

export type { Principal } from '@garage/subgraph-kit';
import type { Principal } from '@garage/subgraph-kit';

type Problem = { path: string; reason: string };

/** Runs a query through the gateway as the signed-in person. The inner marker keeps it from loading screens. It only limits the caller: a client that sends it itself just stops being able to load screens. */
export async function throughGateway(deps: Deps, query: string, variables: Record<string, unknown>, ctx: { token: string; requestId: string; traceparent?: string | undefined }, extraHeaders: Record<string, string> = {}) {
  const started = Date.now();
  // This call is a span of the trace it was made in, so the page's data shows up under the page.
  const span = ctx.traceparent ? startClientSpan('screen query through the gateway', ctx.traceparent) : undefined;
  try {
    const response = await fetch(deps.gatewayUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ctx.token}`, 'x-garage-inner': 'screen-service', ...(span && { traceparent: span.traceparent }), ...extraHeaders },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(7000),
    });
    const body = (await response.json()) as { data?: Record<string, unknown> | null; errors?: { message: string; path?: (string | number)[]; extensions?: { code?: string } }[] };
    span?.end(response.status >= 500 ? new Error(`HTTP ${response.status}`) : undefined, { 'http.status_code': response.status });
    debugGraphql({ route: 'screen service → gateway (the screen\'s own query)', query, variables, status: response.status, ms: Date.now() - started, traceId: span?.traceId, answer: body });
    return { ...body, ms: Date.now() - started, status: response.status };
  } catch (error) {
    span?.end(error);
    debugGraphql({ route: 'screen service → gateway (the screen\'s own query)', query, variables, status: 503, ms: Date.now() - started, traceId: span?.traceId, answer: `no answer: ${error instanceof Error ? error.message : String(error)}` });
    return { data: null, errors: [{ message: error instanceof Error ? error.message : 'The gateway did not answer', extensions: { code: 'UNAVAILABLE' } }], ms: Date.now() - started, status: 503 };
  }
}

/** Reads the params a screen declares from what the app sent. Anything else is dropped. */
export function readParams(file: ScreenFile, raw: Record<string, unknown> | null | undefined): { params: Record<string, string>; variables: Record<string, unknown> } {
  const params: Record<string, string> = {};
  const variables: Record<string, unknown> = {};
  for (const [name, def] of Object.entries(file.params ?? {})) {
    let value = raw?.[name] === undefined || raw?.[name] === null || raw?.[name] === '' ? def.default : String(raw[name]);
    if (value === undefined) {
      if (def.required) throw code(`This page needs "${name}".`, 'BAD_PARAMS');
      continue;
    }
    value = value.slice(0, 200);
    if (def.type === 'id' && !/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw code(`"${name}" is not a valid id.`, 'BAD_PARAMS');
    if (def.type === 'number' && !Number.isFinite(Number(value))) throw code(`"${name}" must be a number.`, 'BAD_PARAMS');
    if (def.type === 'date' && Number.isNaN(Date.parse(value))) throw code(`"${name}" must be a date.`, 'BAD_PARAMS');
    if (def.type === 'choice' && def.choices && !def.choices.includes(value)) continue;
    params[name] = value;
    variables[name] = def.type === 'number' ? Number(value) : value;
  }
  return { params, variables };
}

export interface BuiltScreen {
  id: string;
  version: number;
  variant: string | null;
  title: string;
  params: Record<string, string>;
  /** Values filled in, in words for this person: what an app draws. */
  layout: FinishedLayout;
  /** What the query answered, for the studio to show a person building a screen. Apps are not sent it. */
  data: Record<string, unknown>;
  problems: Problem[];
  maxAgeSec: number;
  info: Record<string, unknown>;
}

export interface Who {
  principal: Principal;
  token: string;
  requestId: string;
  /** The trace this call belongs to, passed on to the screen's own query. */
  traceparent?: string | undefined;
}

/** What an app can draw: what it says, or the core components when it says nothing. */
export const hasFor = (client: Pick<ClientCtx, 'components'>): HasComponent => (client.components ? hasFromList(client.components) : (id) => id.startsWith('core.'));

/** Fills a screen file for a person: prune, adapt to the app, fetch data, put each value where it is shown. */
export async function fillScreen(deps: Deps, record: Pick<ScreenVersion, 'file' | 'version' | 'hash' | 'minRenderer'>, who: Who, client: ClientCtx, rawParams: Record<string, unknown> | null | undefined, isOn: (flag: string) => Promise<boolean>, extraInfo: Record<string, unknown> = {}): Promise<BuiltScreen> {
  const started = Date.now();
  const file = record.file;
  const world = await worldOf(deps.registry);
  const table = componentTable();
  const flagNames = [...world.knownFlags];
  const on = new Set((await Promise.all(flagNames.map(async (f) => ((await isOn(f)) ? [f] : [])))).flat());
  const layout = specFor(pruneLayout(file.layout, { permissions: who.principal.permissions, flags: on }), client.rendererVersion || RENDERER_VERSION, table, hasFor(client));

  const { params, variables } = readParams(file, rawParams);
  let data: Record<string, unknown> = {};
  const problems: Problem[] = [];
  let ms = 0;
  if (file.query) {
    const answer = await throughGateway(deps, file.query, variables, who);
    ms = answer.ms;
    if (answer.data) data = answer.data;
    for (const error of answer.errors ?? []) {
      const reason = error.extensions?.code === 'FORBIDDEN' ? 'FORBIDDEN' : 'UNAVAILABLE';
      if (error.extensions?.code === 'SIGN_IN_REQUIRED') throw code('Sign in first.', 'SIGN_IN_REQUIRED');
      if (!error.path || error.path.length === 0) {
        if (!answer.data || Object.keys(answer.data).length === 0) throw code('The data for this page is not available right now.', 'UNAVAILABLE');
        // It did not say what failed. The page goes on without it, unless an essential part turns out empty.
        problems.push({ path: '/', reason });
        continue;
      }
      problems.push({ path: `/${error.path.filter((p) => typeof p === 'string').join('/')}`, reason });
    }
    // A root field that came back empty because it failed is the page's main data: say so.
    if (answer.errors?.length && Object.values(data).every((v) => v === null) && Object.keys(data).length > 0) {
      throw code('The data for this page is not available right now.', 'UNAVAILABLE');
    }
  }
  const { sub, name, tenant, role, permissions } = who.principal;
  const finished = finishLayout(layout, { data, params, me: { sub, name, tenant, role, permissions }, problems, locale: client.locale ?? 'en-US', timeZone: client.timeZone ?? 'UTC' });
  // Showing the page without an essential part could mislead someone, so it is not shown at all.
  const lost = finished.essentialFailed[0];
  if (lost) {
    if (lost.reason === 'FORBIDDEN') throw code("You can't open this page.", 'FORBIDDEN');
    throw code('This page is not available right now. Try again in a moment.', 'UNAVAILABLE', { element: lost.id });
  }
  return {
    id: file.id,
    version: record.version,
    variant: file.variant ?? null,
    title: file.title,
    params,
    layout: finished.layout,
    data,
    problems,
    maxAgeSec: 0,
    info: { offlineActions: Object.entries(file.actions ?? {}).filter(([, a]) => a.offline).map(([n]) => n), hash: record.hash, minRenderer: record.minRenderer, ms: Date.now() - started, queryMs: ms, requestId: who.requestId, ...extraInfo },
  };
}

/**
 * The version of a screen one person gets. With a preview space (and not in production), the space's own
 * screens are tried first and the environment's after, so a preview shows the whole app with only the
 * changed screens different. A space that is unknown or badly named is skipped without a word.
 */
export async function pickScreenVersion(deps: Pick<Deps, 'registry' | 'env' | 'previewRegistry'>, key: string, viewer: Viewer, space?: string | null) {
  const inSpace = space && deps.env !== 'prod' && deps.previewRegistry && PREVIEW_SPACE.test(space) ? deps.previewRegistry(space) : undefined;
  let tooOld = false;
  for (const registry of inSpace ? [inSpace, deps.registry] : [deps.registry]) {
    const attempt = await pickVersion(registry, key, viewer);
    if (attempt === 'update_required') tooOld = true;
    else if (attempt) return attempt;
  }
  return tooOld ? ('update_required' as const) : undefined;
}

/** Does this screen have an essential element, one this person may see, that this app cannot draw itself? */
function lacksEssential(file: ScreenFile, principal: Principal, flags: ReadonlySet<string>, client: ClientCtx): boolean {
  const seen = pruneLayout(file.layout, { permissions: principal.permissions, flags });
  return missingEssential(seen, client.rendererVersion || RENDERER_VERSION, componentTable(), hasFor(client)).length > 0;
}

/** The whole path for `screen`: profile, permission, variant, version, then fill. */
export async function buildScreen(deps: Deps, id: string, rawParams: Record<string, unknown> | null | undefined, who: Who, client: ClientCtx): Promise<BuiltScreen> {
  const isOn = deps.flags.forRequest(who.principal);
  const profile = await profileFor(deps.registry, client.app);
  // A variant is chosen from the person's role, never named by the caller: `orders.detail~manager` is not a screen id.
  if (id.includes('~')) throw code(`There is no screen "${id}".`, 'NOT_FOUND');
  const moduleId = moduleOf(id);
  if (!(await moduleOn(profile, moduleId, who.principal.tenant, isOn))) throw code(`There is no screen "${id}".`, 'NOT_FOUND');

  const world = await worldOf(deps.registry);
  const flagNames = [...world.knownFlags];
  const on = new Set((await Promise.all(flagNames.map(async (f) => ((await isOn(f)) ? [f] : [])))).flat());
  // An essential element has no stand-in. A version with one this app cannot draw itself is passed over, like a
  // version its renderer is too old for: the live one stands in for the rolling one, an older one for the live
  // one, and the default layout for a role's variant.
  const viewer = { sub: who.principal.sub, tenant: who.principal.tenant, renderer: client.rendererVersion, flags: on as ReadonlySet<string>, accepts: (v: ScreenVersion) => !lacksEssential(v.file, who.principal, on, client) };

  // This person's variant first (named for their role), then the default layout.
  let picked: { version: ScreenVersion; viaRollout: boolean } | undefined;
  let tooOld = false;
  for (const key of [`${id}~${who.principal.role}`, id]) {
    const attempt = await pickScreenVersion(deps, key, viewer, client.preview);
    if (attempt === 'update_required') tooOld = true;
    else if (attempt) {
      picked = attempt;
      break;
    }
  }
  if (!picked) throw tooOld ? code('Update the app to see this page.', 'UPDATE_REQUIRED') : code(`There is no screen "${id}".`, 'NOT_FOUND');
  const record = picked.version;
  // A screen behind a flag does not exist for anyone the flag is off for.
  if (record.file.flag && !on.has(record.file.flag)) throw code(`There is no screen "${id}".`, 'NOT_FOUND');
  if (record.file.permission && !who.principal.permissions.includes(record.file.permission)) {
    throw code("You can't open this page.", 'FORBIDDEN', { needs: record.file.permission });
  }
  return fillScreen(deps, record, who, client, rawParams, isOn, { rollout: picked.viaRollout, status: record.status });
}
export { checkScreenFile };
