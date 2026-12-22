import express, { type Request, type Response } from 'express';
import { checkScreenFile, ModuleFile, type ModuleFile as ModuleFileT, ProfileFile, checkModuleFile, registryKey, ScreenFile, paramHint } from '@garage/screen-schema';
import { hashOf, mayPublish, PREVIEW_SPACE, RegistryError, type Actor, type Registry } from '@garage/registry';
import { tokenVerifier, type Principal } from '@garage/subgraph-kit';
import { buildSchema, GraphQLError, parse, validate } from 'graphql';
import { checkContextFor, fillScreen, type Deps } from './build.js';
import { loadContracts, shortType } from '@garage/contracts';
import { liveScreens, mayDropSpace, release, rollback } from './releases.js';
import type { Logger } from 'pino';

type Authed = Request & { who: Principal; token: string };

/** The REST side the studio and the team command line use. Every call is a signed-in person or team. */
export function registryApi(deps: Deps, registry: Registry, jwksUrl: string, log: Logger) {
  const router = express.Router();
  const verify = tokenVerifier(jwksUrl);

  router.use(express.json({ limit: '1mb' }));
  router.use(async (req, res, next) => {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    try {
      const who = await verify(token);
      (req as Authed).who = who;
      (req as Authed).token = token;
      if (!who.permissions.includes('studio:view') && !who.permissions.includes('studio:publish')) return void res.status(403).json({ message: 'This needs studio access.' });
      // A person with view access may look at a screen as someone else and check a file: neither of those changes anything.
      // Saving, publishing, rolling out and the rest need the permission to publish.
      const readsOnly = req.method === 'POST' && (req.path === '/preview' || req.path === '/check');
      if (req.method !== 'GET' && !readsOnly && !who.permissions.includes('studio:publish')) return void res.status(403).json({ message: 'You can look at screens, but changing one needs the permission to publish. Sign in as a person with that permission (Sam, Vera or Uma).' });
      next();
    } catch {
      res.status(401).json({ message: 'Sign in first.' });
    }
  });

  const actor = (req: Request): Actor => ({ by: (req as Authed).who.name || (req as Authed).who.sub, namespace: (req as Authed).who.ns, correlationId: String(req.header('x-request-id') ?? '') });
  const handle = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (error) {
      if (error instanceof RegistryError) {
        const status = { CONFLICT: 409, NOT_FOUND: 404, INVALID: 422, FORBIDDEN: 403 }[error.code];
        return void res.status(status).json({ code: error.code, message: error.message, problems: error.problems });
      }
      // A screen that cannot be filled (a missing param, no access, the data is not available) says why, so the studio can show it.
      if (error instanceof GraphQLError && error.extensions?.code) return void res.status(422).json({ code: String(error.extensions.code), message: error.message, problems: [] });
      log.error({ error: error instanceof Error ? error.message : String(error) }, 'registry call failed');
      res.status(500).json({ message: 'Something went wrong.' });
    }
  };
  const owns = (req: Request, module: string) => {
    const ns = (req as Authed).who.ns;
    if (!mayPublish(ns, module)) throw new RegistryError('FORBIDDEN', `You may publish for "${ns || 'no module'}" only.`);
  };

  // ---- screens ----
  router.get('/screens', handle(async () => {
    const metas = await registry.list();
    return Promise.all(metas.map(async (m) => {
      const latest = await registry.version(m.key, m.latestVersion);
      const live = m.liveVersion ? await registry.version(m.key, m.liveVersion) : undefined;
      return { ...m, title: (live ?? latest)?.file.title, minRenderer: latest?.minRenderer, owner: latest?.owner, nav: (live ?? latest)?.file.nav ?? null };
    }));
  }));
  router.get('/screens/:key', handle(async (req) => {
    const key = String(req.params.key);
    const meta = await registry.meta(key);
    if (!meta) throw new RegistryError('NOT_FOUND', `There is no screen "${key}".`);
    return { meta, versions: await registry.versions(key), audit: await registry.audit(key) };
  }));
  /**
   * Checks a screen and writes nothing. By default against what is published; a team's pull request can send what
   * it is about to publish with it, so a screen may use what the same change adds:
   *   graph       the public schema as it would be (the subgraph registry's own check answers with it)
   *   module      this screen's module file as it is in the team's repo (its flags)
   */
  router.post('/check', handle(async (req) => {
    const ctx = await checkContextFor(deps)();
    if (typeof req.body?.graph === 'string' && req.body.graph.trim()) {
      try {
        ctx.graph = buildSchema(req.body.graph);
      } catch (error) {
        throw new RegistryError('INVALID', 'The graph to check against does not parse.', [error instanceof Error ? error.message : String(error)]);
      }
    }
    const parsed = ScreenFile.safeParse(req.body?.file);
    const moduleId = parsed.success ? parsed.data.id.split('.')[0]! : '';
    const sent = ModuleFile.safeParse(req.body?.module);
    const module = sent.success && sent.data.id === moduleId ? sent.data : parsed.success ? (await registry.getDoc<ModuleFileT>('module', moduleId))?.body : undefined;
    if (sent.success && sent.data.id === moduleId) ctx.knownFlags = new Set([...(ctx.knownFlags ?? []), ...sent.data.flags]);
    return { problems: checkScreenFile(req.body?.file, { ...ctx, ...(module && { module }) }) };
  }));
  /** A screen's module is the part of its key before the first dot (orders.detail~manager is the orders module). */
  const moduleOfKey = (req: Request) => String(req.params.key).split('.')[0]!;
  router.post('/screens/:key/publish', handle(async (req) => {
    owns(req, moduleOfKey(req));
    const { version, percent, flag, tenants, note } = req.body ?? {};
    // A share is 1 to 100. An empty or zero share used to be dropped, which published to everyone.
    const share = percent === undefined || percent === null || percent === '' ? undefined : Number(percent);
    if (share !== undefined && (!Number.isInteger(share) || share < 1 || share > 100)) throw new RegistryError('INVALID', 'A rollout share is a whole number from 1 to 100.');
    return registry.publish(String(req.params.key), Number(version), actor(req), { ...(share !== undefined && { percent: share }), ...(flag && { flag: String(flag) }), ...(Array.isArray(tenants) && { tenants: tenants.map(String) }), note: String(note ?? '') });
  }));
  router.post('/screens/:key/stop-rollout', handle((req) => (owns(req, moduleOfKey(req)), registry.stopRollout(String(req.params.key), actor(req), String(req.body?.note ?? '')))));
  router.post('/screens/:key/retire', handle((req) => (owns(req, moduleOfKey(req)), registry.retire(String(req.params.key), Number(req.body?.version), actor(req), String(req.body?.note ?? '')))));
  router.post('/screens/:key/unpublish', handle((req) => (owns(req, moduleOfKey(req)), registry.unpublish(String(req.params.key), actor(req), String(req.body?.note ?? '')))));
  router.delete('/screens/:key', handle((req) => (owns(req, moduleOfKey(req)), registry.remove(String(req.params.key), actor(req), String(req.query.note ?? '')))));

  /**
   * A release: a screen made live here, with where it came from. A merge in a repository sends one to dev; a
   * promotion sends the same file, with its hash, to the next environment. The same content again changes nothing.
   */
  router.post('/releases', handle(async (req) => {
    owns(req, String(req.body?.file?.id ?? '').split('.')[0]!);
    return release(registry, req.body, actor(req));
  }));
  router.post('/screens/:key/rollback', handle(async (req) => {
    owns(req, moduleOfKey(req));
    const to = req.body?.to;
    if (to !== undefined && (!Number.isInteger(to) || to < 1)) throw new RegistryError('INVALID', 'to is a version number.');
    return rollback(registry, String(req.params.key), to, actor(req));
  }));
  /** What is live in this environment, with each version's hash: what `garage diff` and `garage promote` compare. */
  router.get('/live', handle(async (req) => ({ env: process.env.GARAGE_ENV ?? 'local', screens: await liveScreens(registry, typeof req.query.module === 'string' ? req.query.module : undefined) })));

  /**
   * A preview space: screens published to it show instead of the live ones for a request that names it, and
   * nothing else changes. It expires by itself (seven days), and closing a pull request drops it at once.
   * Production has none.
   */
  const space = (req: Request) => {
    if (deps.env === 'prod' || !deps.previewRegistry) throw new RegistryError('FORBIDDEN', 'Production has no preview spaces.');
    const name = String(req.params.space);
    if (!PREVIEW_SPACE.test(name)) throw new RegistryError('INVALID', `"${name}" is not a preview space name such as pr-123 or new-help-page.`);
    return name;
  };
  router.post('/previews/:space/screens', handle(async (req) => {
    const name = space(req);
    owns(req, String(req.body?.file?.id ?? '').split('.')[0]!);
    const { result, version } = await deps.previewRegistry!(name).release(req.body?.file, actor(req), {});
    return { space: name, result, key: version.key, version: version.version, hash: version.hash };
  }));
  router.delete('/previews/:space', handle(async (req) => {
    const name = space(req);
    if (!(await mayDropSpace(deps.previewRegistry!(name), (req as Authed).who.ns))) throw new RegistryError('FORBIDDEN', `The space "${name}" holds another team's screens.`);
    return { space: name, removed: await deps.dropPreview!(name) };
  }));

  /** Previews an unsaved file for a chosen person, with real data. Nothing is saved. */
  router.post('/preview', handle(async (req) => {
    const file = ScreenFile.safeParse(req.body?.file);
    if (!file.success) throw new RegistryError('INVALID', 'The screen is not valid.', file.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
    // A preview acts as another person, so it may only read: never a mutation or a subscription.
    try {
      const doc = parse(file.data.query ?? '{ __typename }');
      if (doc.definitions.some((d) => d.kind !== 'OperationDefinition' || d.operation !== 'query')) throw new Error('not a query');
    } catch {
      throw new RegistryError('INVALID', 'A preview runs queries only.');
    }
    const asToken = String(req.body?.asToken ?? '');
    const target = await verify(asToken).catch(() => undefined);
    if (!target) throw new RegistryError('INVALID', 'Choose a person to preview as.');
    const isOn = deps.flags.forRequest(target);
    const client = { app: String(req.body?.app ?? 'garage-web'), platform: String(req.body?.platform ?? 'web'), rendererVersion: String(req.body?.rendererVersion ?? '1.1.0'), components: loadContracts().map((c) => c.id) };
    try {
      return await fillScreen(deps, { file: file.data, version: 0, hash: 'preview', minRenderer: '' }, { principal: target, token: asToken, requestId: `preview-${Date.now()}` }, client, req.body?.params, isOn, { preview: true });
    } catch (error) {
      // The studio's person is choosing params by hand, so a missing one is told with how to give it.
      if (error instanceof GraphQLError && error.extensions?.code === 'BAD_PARAMS') throw new GraphQLError(`${error.message} Type it in the Params box, for example ${paramHint(file.data.params) || 'name=value'}.`, { extensions: error.extensions });
      throw error;
    }
  }));

  // ---- documents ----
  router.get('/modules', handle(async () => (await registry.docs<never>('module')).map((d) => ({ id: d.id, version: d.version, ...(d.body as object) }))));
  router.put('/modules/:id', handle(async (req) => {
    owns(req, String(req.params.id));
    const problems = checkModuleFile(req.body?.module);
    if (problems.length > 0) throw new RegistryError('INVALID', 'The module file did not pass its checks.', problems);
    const body = ModuleFile.parse(req.body.module);
    if (body.id !== req.params.id) throw new RegistryError('INVALID', 'The id does not match.');
    const version = await registry.putDoc('module', body.id, body, actor(req));
    return { version };
  }));
  router.get('/profiles', handle(async () => (await registry.docs<never>('profile')).map((d) => ({ id: d.id, version: d.version, ...(d.body as object) }))));
  router.put('/profiles/:app', handle(async (req) => {
    if ((req as Authed).who.ns !== '*') throw new RegistryError('FORBIDDEN', 'Only the platform team changes app profiles.');
    const body = ProfileFile.safeParse(req.body?.profile);
    if (!body.success) throw new RegistryError('INVALID', 'The profile is not valid.', body.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
    return { version: await registry.putDoc('profile', body.data.app, body.data, actor(req)) };
  }));
  // The graph belongs to the subgraph registry (the graph repo). The studio's graph page reads it through here.
  router.get('/graph', handle(async (req) => {
    const response = await fetch(`${deps.graphUrl}/registry/graph`, { headers: { authorization: `Bearer ${(req as Authed).token}` }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new RegistryError('INVALID', `The subgraph registry answered ${response.status}.`);
    return response.json();
  }));

  router.get('/flags', handle(async () => {
    const modules = await registry.docs<{ id: string; flags: string[] }>('module');
    return modules.flatMap((m) => m.body.flags.map((key) => ({ key, module: m.id })));
  }));
  // The components teams own are the contracts this service was built with (platform-sdk/contracts/<team>/), not something a
  // team publishes: one list, each component once, under the module named like its namespace.
  router.get('/components', handle(async () => loadContracts().filter((c) => !c.id.startsWith('core.')).map((c) => ({ id: c.id, type: shortType(c.id), description: c.description, since: c.since ?? '1.0.0', module: c.id.split('.')[0]!, props: c.props, example: c.example, fallback: c.fallback }))));
  router.get('/history/:kind/:id', handle(async (req) => registry.docHistory(String(req.params.kind) as never, String(req.params.id))));
  router.get('/key/:id', handle(async (req) => ({ key: registryKey({ id: String(req.params.id) }) })));
  return router;
}
