import { GraphQLError } from 'graphql';
import { moduleOf, registryKey } from '@garage/screen-schema';
import { moduleOn, profileFor, throughGateway, worldOf, type ClientCtx, type Deps, type Who } from './build.js';

const fail = (message: string, code: string) => new GraphQLError(message, { extensions: { code } });

export interface RunActionInput {
  screen: string;
  variant?: string | null;
  version: number;
  action: string;
  input?: Record<string, unknown> | null;
  key: string;
}

const lookup = (from: unknown, path: string) => path.split('.').reduce<unknown>((v, step) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[step] : undefined), from);

/** An action that did not run: what to tell the person, and which fields to point at. */
const refused = (message: string, fieldProblems: { field: string; message: string }[] = []) => ({ ok: false, message, fieldProblems, navigate: null, refresh: false });

/**
 * Runs an action of a published screen: the app sends only its name and the form's values. The
 * mutation is the one stored in that version, so the app never holds one and cannot run any other.
 */
export async function runAction(deps: Deps, input: RunActionInput, who: Who, client: ClientCtx) {
  // The layout a person sees is chosen by their role, as `screen` does. A variant of another role is not theirs to run.
  if (input.screen.includes('~') || (input.variant && input.variant !== who.principal.role)) throw fail('That page is out of date. Load it again.', 'NOT_FOUND');
  const key = input.variant ? `${input.screen}~${input.variant}` : input.screen;
  const record = await deps.registry.version(key, input.version);
  const meta = await deps.registry.meta(key);
  if (!record || !meta || record.status !== 'published') throw fail('That page is out of date. Load it again.', 'NOT_FOUND');
  const isOn = deps.flags.forRequest(who.principal);
  const profile = await profileFor(deps.registry, client.app);
  if (!(await moduleOn(profile, moduleOf(input.screen), who.principal.tenant, isOn))) throw fail('That page is not available.', 'NOT_FOUND');
  if (record.file.flag && !(await isOn(record.file.flag))) throw fail('That page is not available.', 'NOT_FOUND');
  const action = record.file.actions?.[input.action];
  if (!action) throw fail(`There is no action "${input.action}" on this page.`, 'NOT_FOUND');
  const needs = action.permission ?? record.file.permission;
  if (needs && !who.principal.permissions.includes(needs)) return refused("You can't do that.");
  const values = input.input && typeof input.input === 'object' ? input.input : {};
  if (JSON.stringify(values).length > 20_000) throw fail('That is too much to send.', 'BAD_INPUT');

  if (action.check) {
    const variables = Object.fromEntries(Object.entries(action.check.variables).map(([name, field]) => [name, values[field]]));
    const asked = await throughGateway(deps, action.check.query, variables, who, {});
    // A question that could not be answered is not the same as "no": a person is not told a record is not theirs when the service was busy.
    if (!asked.data || (asked.errors ?? []).length > 0) {
      return refused('We could not check that right now. Try again in a moment.');
    }
    const first = Object.values(asked.data)[0];
    const empty = first === null || first === undefined || (Array.isArray(first) && first.length === 0);
    if (empty) {
      const field = Object.values(action.check.variables)[0] ?? '_';
      const message = action.check.message ?? "That isn't available to you.";
      return refused(message, [{ field, message }]);
    }
  }

  const answer = await throughGateway(deps, action.mutation, { input: values }, who, { 'idempotency-key': input.key });
  const first = answer.data ? Object.values(answer.data)[0] : undefined;
  const result = (first && typeof first === 'object' ? first : {}) as Record<string, unknown>;
  const fieldProblems = (Array.isArray(result.problems) ? result.problems : []).flatMap((p) => {
    const item = p as { field?: string; message?: string };
    return item.message ? [{ field: item.field ?? '_', message: item.message }] : [];
  });
  const errors = answer.errors ?? [];
  if (errors.some((e) => e.extensions?.code === 'FORBIDDEN')) return refused("You can't do that.");
  if (errors.length > 0 && !answer.data) return refused('That did not work. Try again.');
  const general = fieldProblems.filter((p) => p.field === '_');
  const perField = fieldProblems.filter((p) => p.field !== '_');
  if (fieldProblems.length > 0) return refused(general[0]?.message ?? 'Fix the problems below.', perField);

  const then = action.then;
  let navigate: { screen: string; params: Record<string, string> } | null = null;
  if (then?.navigate) {
    const params = Object.fromEntries(Object.entries(then.navigate.params ?? {}).map(([k, v]) => [k, typeof v === 'string' ? v : String(lookup(result, v.$result) ?? '')]));
    navigate = { screen: then.navigate.screen, params };
  }
  return { ok: true, message: then?.message ?? null, fieldProblems: [], navigate, refresh: then?.refresh ?? !navigate };
}

/** The menu: what this app shows, to this business and person, and the screen to start on. */
export async function navigationFor(deps: Deps, who: Who, client: ClientCtx) {
  const profile = await profileFor(deps.registry, client.app);
  const isOn = deps.flags.forRequest(who.principal);
  const world = await worldOf(deps.registry);
  const has = (p?: string) => !p || who.principal.permissions.includes(p);
  const items: { label: string; screen: string }[] = [];
  for (const entry of profile.modules) {
    if (!(await moduleOn(profile, entry.id, who.principal.tenant, isOn))) continue;
    const module = world.modules.get(entry.id);
    if (!module) continue;
    for (const nav of module.nav) {
      if (!has(nav.permission)) continue;
      // A screen with nothing live is not in the menu.
      const meta = await deps.registry.meta(nav.screen);
      if (!meta || (meta.liveVersion === 0 && !meta.rolling)) continue;
      // A screen behind a flag is in the menu only while the flag is on.
      const live = meta.liveVersion > 0 ? await deps.registry.version(nav.screen, meta.liveVersion) : undefined;
      if (live?.file.flag && !(await isOn(live.file.flag))) continue;
      items.push({ label: nav.label, screen: nav.screen });
    }
    // Pages made in the studio carry their own menu entry.
    for (const meta of await deps.registry.list()) {
      if (moduleOf(meta.key) !== entry.id || meta.liveVersion === 0 || meta.key.includes('~') || module.nav.some((n) => n.screen === meta.key)) continue;
      const live = await deps.registry.version(meta.key, meta.liveVersion);
      if (live?.file.flag && !(await isOn(live.file.flag))) continue;
      if (live?.file.nav && has(live.file.nav.permission) && !items.some((i) => i.screen === meta.key)) items.push({ label: live.file.nav.label, screen: meta.key });
    }
  }
  const startOk = items.some((i) => i.screen === profile.start);
  return { start: startOk ? profile.start : (items[0]?.screen ?? profile.start), items };
}
export { registryKey };
