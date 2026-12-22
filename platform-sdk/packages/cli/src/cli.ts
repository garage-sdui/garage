#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { defaultSpace, firstArgument, provenanceFrom, resolveEnv, safeSpace, type ResolvedEnv } from './environments.js';
import { publishAll } from './publish.js';
import { diffLive, planPromotion, planRollout, type LiveEntry } from './promote.js';
import { execFileSync } from 'node:child_process';
import { checkModuleFile, checkScreenFile, ModuleFile, registryKey, ScreenFile } from '@garage/screen-schema';

/** garage.config.json, in a team's repo. */
interface Config {
  team: string;
  /** The module files, one per module. */
  modules: string[];
  /** The screens folder. */
  screens: string;
  /** The team's schema, and where its subgraph answers. */
  graph?: { name: string; schema: string; url: string };
  /** Where each environment's screen service is: dev, staging, prod. */
  environments?: Record<string, string>;
}

const env = process.env;
const screensUrl = env.GARAGE_SCREENS_URL ?? 'http://127.0.0.1:5410';
const graphUrl = env.GARAGE_GRAPH_URL ?? 'http://127.0.0.1:5405';
const identityUrl = env.GARAGE_IDENTITY_URL ?? 'http://127.0.0.1:5430';

const args = process.argv.slice(2);
const command = args[0];
const flag = (name: string) => args.includes(`--${name}`);
/** The screen or module a command names, wherever it stands among the flags. */
const subject = firstArgument(args, ['from', 'to', 'env', 'percent', 'version', 'space']);
/** The value after a flag: --rollout 10 */
const valueOf = (name: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const say = (text: string) => console.log(text);
const fail = (text: string): never => {
  console.error(text);
  process.exit(1);
};

const config: Config = (() => {
  const path = join(process.cwd(), 'garage.config.json');
  if (!existsSync(path)) return fail('There is no garage.config.json here. Run garage from your team repo.');
  return JSON.parse(readFileSync(path, 'utf8')) as Config;
})();

function filesIn(dir: string, ext: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesIn(path, ext) : path.endsWith(ext) ? [path] : [];
  });
}
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as unknown;

function load() {
  const modules = config.modules.map((file) => ({ file, body: readJson(file) as { id: string; flags?: string[] } }));
  const screens = filesIn(config.screens, '.json').map((file) => ({ file, body: readJson(file) }));
  return { modules, screens };
}

async function token(): Promise<string> {
  const response = await fetch(`${identityUrl}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: config.team, secret: env.GARAGE_TEAM_SECRET ?? 'local-team-secret' }) }).catch(() => undefined);
  if (!response?.ok) return fail(`Could not sign in as ${config.team}. Is the platform running? (${identityUrl})`);
  return ((await response.json()) as { token: string }).token;
}

/** The graph belongs to the subgraph registry; modules and screens belong to the screen service. */
async function call(method: string, path: string, body: unknown, bearer: string, at?: string) {
  const [base, who] = at ? [at, 'the screen service'] : path.startsWith('/graph') ? [graphUrl, 'the subgraph registry'] : [screensUrl, 'the screen service'];
  const response = await fetch(`${base}/registry${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` }, ...(body !== undefined && { body: JSON.stringify(body) }) }).catch((e: Error) => fail(`Could not reach ${who} at ${base}: ${e.message}`));
  const json = (await response.json().catch(() => ({}))) as { message?: string; problems?: string[] };
  return { ok: response.ok, status: response.status, json };
}

const git = (gitArgs: string[]) => {
  try {
    return execFileSync('git', gitArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return undefined;
  }
};

/** An environment named on the command line: where it is, or why it cannot be found. */
function environment(name: string | undefined, what = '--env'): ResolvedEnv {
  if (!name) return fail(`Say which environment: ${what} dev`);
  try {
    return resolveEnv(name, config, env);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

async function tokenFor(e: ResolvedEnv): Promise<string> {
  if (!e.identity) return token();
  const response = await fetch(`${e.identity}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: config.team, secret: env[`GARAGE_ENV_${e.name.toUpperCase()}_SECRET`] ?? env.GARAGE_TEAM_SECRET ?? 'local-team-secret' }) }).catch(() => undefined);
  if (!response?.ok) return fail(`Could not sign in to ${e.name} as ${config.team}. (${e.identity})`);
  return ((await response.json()) as { token: string }).token;
}

const fromScope = (scope: string | undefined) => (entry: LiveEntry) => !scope || entry.key === scope || entry.key.split('.')[0] === scope;

async function liveIn(e: ResolvedEnv, bearer: string): Promise<LiveEntry[]> {
  const r = await call('GET', '/live', undefined, bearer, e.screens);
  if (!r.ok) return fail(`Could not read what is live in ${e.name}: ${r.json.message ?? r.status}`);
  return (r.json as unknown as { screens: LiveEntry[] }).screens;
}

/** Checks on this computer: no platform needed. */
function checkLocal(): string[] {
  const { modules, screens } = load();
  const problems: string[] = [];
  const parsedModules = new Map<string, ModuleFile>();
  for (const m of modules) {
    const found = checkModuleFile(m.body);
    for (const p of found) problems.push(`${m.file}: ${p}`);
    const parsed = ModuleFile.safeParse(m.body);
    if (parsed.success) parsedModules.set(parsed.data.id, parsed.data);
  }
  const seen = new Set<string>();
  for (const s of screens) {
    const parsed = ScreenFile.safeParse(s.body);
    const module = parsed.success ? parsedModules.get(parsed.data.id.split('.')[0]!) : undefined;
    for (const p of checkScreenFile(s.body, { ...(module && { module }) })) problems.push(`${s.file}: ${p}`);
    if (parsed.success) {
      const key = registryKey(parsed.data);
      if (seen.has(key)) problems.push(`${s.file}: "${key}" is in two files`);
      seen.add(key);
    }
  }
  for (const module of parsedModules.values()) for (const screen of module.screens) if (!screens.some((s) => (s.body as { id?: string; variant?: string }).id === screen && !(s.body as { variant?: string }).variant)) problems.push(`module ${module.id}: screen "${screen}" has no file`);
  return problems;
}

/** The schema against the live graph: it must join the others, only add, and break no screen. Writes nothing. */
async function checkSchema(bearer: string): Promise<{ problems: string[]; graph?: string }> {
  if (!config.graph) return { problems: [] };
  const answer = await call('POST', `/graph/${config.graph.name}/check`, { sdl: readFileSync(config.graph.schema, 'utf8'), url: config.graph.url }, bearer);
  if (!answer.ok) return { problems: [`schema "${config.graph.name}": ${answer.json.message}${(answer.json.problems ?? []).map((p) => `\n  - ${p}`).join('')}`] };
  return { problems: [], graph: (answer.json as { publicSdl?: string }).publicSdl };
}

/**
 * Every screen against the platform, with this repo's own module files as they are here. Against
 * `graph` when given (the graph as this repo's schema would make it), else the live one. Writes nothing.
 */
async function checkScreens(bearer: string, graph?: string): Promise<string[]> {
  const { modules, screens } = load();
  const problems: string[] = [];
  for (const s of screens) {
    const module = modules.find((m) => m.body.id === String((s.body as { id?: string }).id ?? '').split('.')[0]);
    const answer = await call('POST', '/check', { file: s.body, ...(graph && { graph }), ...(module && { module: module.body }) }, bearer);
    if (!answer.ok) return [`The check failed: ${answer.json.message ?? answer.status}`];
    for (const p of (answer.json as { problems?: string[] }).problems ?? []) problems.push(`${relative(process.cwd(), s.file)}: ${p}`);
  }
  return problems;
}

/** What a pull request asks: the schema, then the screens against the graph as the schema would make it. */
async function checkRemote(bearer: string): Promise<string[]> {
  const schema = await checkSchema(bearer);
  return [...schema.problems, ...(await checkScreens(bearer, schema.graph))];
}

async function main() {
  if (command === 'check') {
    const problems = checkLocal();
    if (flag('remote')) problems.push(...(await checkRemote(await token())));
    if (problems.length > 0) {
      for (const p of problems) console.error(`✗ ${p}`);
      return fail(`${problems.length} problem${problems.length === 1 ? '' : 's'}. Nothing was published.`);
    }
    return say(`✓ ${load().screens.length} screens and ${config.modules.length} module file${config.modules.length === 1 ? '' : 's'} pass${flag('remote') ? ', also against the live graph' : ''}.`);
  }

  if (command === 'publish') {
    const problems = checkLocal();
    if (problems.length > 0) {
      for (const p of problems) console.error(`✗ ${p}`);
      return fail('Fix these first. Nothing was published.');
    }
    // Without --env: the screen service this command line points at, such as the stack on this computer.
    const named = valueOf('env');
    const target: ResolvedEnv = named === undefined ? { name: 'dev', screens: screensUrl, identity: undefined } : environment(named);
    const bearer = await token();
    const targetBearer = await tokenFor(target);
    const { modules, screens } = load();
    const out = await publishAll({
      call: (method, path, body, base) => call(method, path, body, base === graphUrl ? bearer : targetBearer, base === graphUrl ? undefined : base),
      graphUrl,
      screensUrl: target.screens,
      ...(config.graph && { graph: { name: config.graph.name, sdl: readFileSync(config.graph.schema, 'utf8'), url: config.graph.url } }),
      modules,
      screens: screens.map((screen) => ({ file: relative(process.cwd(), screen.file), body: screen.body })),
      provenance: provenanceFrom(env, git),
    });
    for (const line of out.lines) say(line);
    for (const error of out.errors) console.error(error);
    return out.failed ? fail('Not everything was published.') : undefined;
  }

  if (command === 'diff') {
    const a = environment(valueOf('from'), '--from');
    const b = environment(valueOf('to'), '--to');
    const scope = subject;
    const lines = diffLive((await liveIn(a, await tokenFor(a))).filter(fromScope(scope)), (await liveIn(b, await tokenFor(b))).filter(fromScope(scope)));
    const mark = { same: '=', changed: '~', 'only-from': '+', 'only-to': '-' } as const;
    const note = { same: 'same', changed: `differs (${a.name} v${'{from}'} · ${b.name} v${'{to}'})`, 'only-from': `only in ${a.name}`, 'only-to': `only in ${b.name}` } as const;
    for (const l of lines) say(`${mark[l.status]} ${l.key}  ${note[l.status].replace('{from}', String(l.from?.version)).replace('{to}', String(l.to?.version))}`);
    const changed = lines.filter((l) => l.status !== 'same').length;
    return say(changed === 0 ? `✓ ${a.name} and ${b.name} hold the same screens.` : `${changed} difference${changed === 1 ? '' : 's'}. garage promote --from ${a.name} --to ${b.name} copies what ${a.name} has.`);
  }

  if (command === 'promote') {
    const a = environment(valueOf('from'), '--from');
    const b = environment(valueOf('to'), '--to');
    const percent = valueOf('percent') === undefined ? undefined : Number(valueOf('percent'));
    if (percent !== undefined && (!Number.isInteger(percent) || percent < 1 || percent > 99)) return fail('--percent takes a share from 1 to 99.');
    const scopeArg = subject;
    const mine = scopeArg ? [scopeArg] : load().modules.map((m) => m.body.id);
    const inScope = (entry: LiveEntry) => mine.some((scope) => fromScope(scope)(entry));
    const fromToken = await tokenFor(a);
    const toToken = await tokenFor(b);
    const source = (await liveIn(a, fromToken)).filter(inScope);
    const target = (await liveIn(b, toToken)).filter(inScope);
    const plan = planPromotion(source, target);
    if (plan.length === 0) return say(`✓ Nothing to promote: ${b.name} already holds what ${a.name} has for ${mine.join(', ')}.`);
    if (flag('dry-run')) return say(`Would promote from ${a.name} to ${b.name}:\n${plan.map((key) => `  ${key}`).join('\n')}`);
    let refused = 0;
    for (const key of plan) {
      const got = await call('GET', `/screens/${key}`, undefined, fromToken, a.screens);
      const { meta, versions } = got.json as unknown as { meta: { liveVersion: number }; versions: { version: number; file: unknown; hash: string }[] };
      const live = versions?.find((v) => v.version === meta?.liveVersion);
      if (!got.ok || !live) {
        refused += 1;
        console.error(`✗ ${key}: could not read it from ${a.name}`);
        continue;
      }
      const r = await call('POST', '/releases', { file: live.file, hash: live.hash, promotedFrom: { env: a.name, version: live.version }, ...(percent && { percent }) }, toToken, b.screens);
      if (!r.ok) {
        refused += 1;
        console.error(`✗ ${key}: ${r.json.message}\n${(r.json.problems ?? []).map((p) => `  - ${p}`).join('\n')}`);
        continue;
      }
      const out = r.json as unknown as { result: string; version: number };
      say(`✓ ${key}: ${out.result === 'same' ? 'already there' : `${percent ? `rolling out to ${percent}% in` : 'live in'} ${b.name} as version ${out.version}`} (from ${a.name} version ${live.version})`);
    }
    return refused > 0 ? fail(`${refused} screen${refused === 1 ? '' : 's'} could not be promoted. The rest were.`) : undefined;
  }

  if (command === 'rollback') {
    const key = subject;
    if (!key) return fail('Say which screen: garage rollback vehicles.detail --env prod');
    const e = environment(valueOf('env'));
    const to = valueOf('to') === undefined ? undefined : Number(valueOf('to'));
    if (to !== undefined && (!Number.isInteger(to) || to < 1)) return fail('--to takes a version number.');
    const r = await call('POST', `/screens/${key}/rollback`, to ? { to } : {}, await tokenFor(e), e.screens);
    if (!r.ok) return fail(`✗ ${r.json.message}`);
    return say(`✓ ${key} in ${e.name} is back on version ${(r.json as unknown as { liveVersion: number }).liveVersion}.`);
  }

  if (command === 'rollout') {
    // Widen what is rolling out (100 makes it live for everyone) or stop it. Needs no rebuild and no new release.
    const key = subject;
    if (!key) return fail('Say which screen: garage rollout vehicles.detail --env prod --percent 50');
    const e = environment(valueOf('env'));
    const bearer = await tokenFor(e);
    const got = await call('GET', `/screens/${key}`, undefined, bearer, e.screens);
    if (!got.ok) return fail(`✗ ${got.json.message ?? 'Not found'}`);
    const meta = (got.json as unknown as { meta: { liveVersion: number; latestVersion: number; rolling?: { version: number; percent: number } } }).meta;
    const percent = valueOf('percent') === undefined ? undefined : Number(valueOf('percent'));
    const version = valueOf('version') === undefined ? undefined : Number(valueOf('version'));
    const plan = planRollout(meta, { percent, stop: flag('stop'), version });
    if ('error' in plan) return fail(plan.error);
    const r = plan.action === 'stop' ? await call('POST', `/screens/${key}/stop-rollout`, {}, bearer, e.screens) : await call('POST', `/screens/${key}/publish`, { version: plan.version, ...(plan.percent < 100 && { percent: plan.percent }), note: `Rollout to ${plan.percent}% from the command line` }, bearer, e.screens);
    if (!r.ok) return fail(`✗ ${r.json.message}`);
    return say(plan.action === 'stop' ? `✓ ${key} in ${e.name}: the rollout is stopped; everyone is on version ${meta.liveVersion}.` : plan.percent === 100 ? `✓ ${key} in ${e.name}: version ${plan.version} is live for everyone.` : `✓ ${key} in ${e.name}: version ${plan.version} is rolling out to ${plan.percent}% of people.`);
  }

  if (command === 'preview') {
    // This commit's screens in a space of their own: shown instead of the live ones for a request that names the
    // space, and nowhere else. The space expires by itself; --close removes it now (when a pull request closes).
    const named = valueOf('space');
    const space = named === undefined ? defaultSpace(env, git) : safeSpace(named);
    if (!space) return fail('Name the space: garage preview --space new-help-page (or run it from a git branch or a pull request).');
    const e = valueOf('env') ? environment(valueOf('env')) : undefined;
    const bearer = e ? await tokenFor(e) : await token();
    if (flag('close')) {
      const r = await call('DELETE', `/previews/${space}`, undefined, bearer, e?.screens);
      if (!r.ok) return fail(`✗ ${r.json.message ?? r.status}`);
      return say(`✓ preview space ${space} removed (${(r.json as unknown as { removed: number }).removed} items).`);
    }
    const problems = checkLocal();
    if (problems.length > 0) {
      for (const p of problems) console.error(`✗ ${p}`);
      return fail('Fix these first. Nothing was put in the space.');
    }
    const { screens } = load();
    let refused = 0;
    for (const s of screens) {
      const r = await call('POST', `/previews/${space}/screens`, { file: s.body }, bearer, e?.screens);
      if (!r.ok) {
        refused += 1;
        console.error(`✗ ${relative(process.cwd(), s.file)}: ${r.json.message}\n${(r.json.problems ?? []).map((p) => `  - ${p}`).join('\n')}`);
        continue;
      }
      say(`✓ ${relative(process.cwd(), s.file)}: in ${space}`);
    }
    if (refused > 0) return fail(`${refused} screen${refused === 1 ? '' : 's'} was refused. The rest are in the space.`);
    return say(`Open the web app with ?preview=${space} to see them. The space expires in seven days; garage preview --close removes it now.`);
  }

  if (command === 'lint') {
    // Who may import whom in this team repo. No platform needed.
    const { lint, teamRules } = await import('./lint.js');
    const found = lint(process.cwd(), teamRules(process.cwd()));
    for (const f of found) console.error(`✗ ${f.file}:${f.line}  ${f.message}  (${f.rule})`);
    if (found.length > 0) return fail(`${found.length} boundary problem${found.length === 1 ? '' : 's'}.`);
    return say('✓ This repo keeps to its boundaries: its graph and service apart, its modules apart, and nothing taken from outside the repo or from other parts of the platform.');
  }

  if (command === 'pull') {
    const id = args[1];
    if (!id) return fail('Say which screen: garage pull orders.detail');
    const bearer = await token();
    const r = await call('GET', `/screens/${id}`, undefined, bearer);
    if (!r.ok) return fail(r.json.message ?? 'Not found');
    const { meta, versions } = r.json as unknown as { meta: { liveVersion: number }; versions: { version: number; file: unknown }[] };
    const live = versions.find((v) => v.version === meta.liveVersion);
    if (!live) return fail('Nothing is live for that screen.');
    const existing = filesIn(config.screens, '.json').find((f) => (readJson(f) as { id?: string; variant?: string }).id === id.split('~')[0] && ((readJson(f) as { variant?: string }).variant ?? '') === (id.split('~')[1] ?? ''));
    const target = existing ?? join(config.screens, id.split('.')[0]!, `${id}.json`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(live.file, null, 2)}\n`);
    return say(`✓ wrote version ${live.version} to ${target}`);
  }

  say('garage check [--remote]    check screens and module files; --remote also checks against the live graph\ngarage publish [--env E]     publish the schema and modules, and release every screen with where it came from\ngarage lint                check who imports whom in this repo (graph and service apart, modules apart)\ngarage pull <screen>       write the live version back to the file\ngarage publish --env <dev|staging|prod>   release this commit\'s screens to an environment, with where they came from\ngarage diff --from <env> --to <env> [module]   what differs between two environments\ngarage promote --from <env> --to <env> [module|screen] [--percent N] [--dry-run]   copy what is live in one environment to the next\ngarage rollback <screen> --env <env> [--to N]   go back to an earlier version\ngarage rollout <screen> --env <env> (--percent N | --stop) [--version N]   send what is rolling out to more people (100 is everyone), or stop it\ngarage preview [--space name] [--env dev] [--close]   put this commit\'s screens in a throwaway space; open the web app with ?preview=<space>');
  process.exit(command ? 1 : 0);
}

await main();
