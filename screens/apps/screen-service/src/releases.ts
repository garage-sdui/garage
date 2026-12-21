import { ScreenFile } from '@garage/screen-schema';
import { mayPublish, RegistryError, type Actor, type Provenance, type Registry, type ScreenMeta } from '@garage/registry';

const ENVS = ['local', 'dev', 'staging', 'prod'];
const bad = (message: string, problems: string[] = []) => new RegistryError('INVALID', message, problems);

/** What a release carries: the file, and where it came from. */
export interface ReleaseInput {
  file: unknown;
  /** The hash the file had where it was tested; refused if the file here hashes differently. */
  hash?: string;
  provenance?: Provenance;
  promotedFrom?: { env: string; version: number };
  /** A share (1 to 99) to roll a version that is new here out to first. */
  percent?: number;
}

function read(body: unknown): ReleaseInput {
  if (typeof body !== 'object' || body === null) throw bad('A release needs a file.');
  const b = body as Record<string, unknown>;
  if (typeof b.file !== 'object' || b.file === null) throw bad('A release needs a file.');
  const input: ReleaseInput = { file: b.file };
  if (b.hash !== undefined) {
    if (typeof b.hash !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(b.hash)) throw bad('The hash is not a sha256 hash such as sha256:0123…');
    input.hash = b.hash;
  }
  if (b.provenance !== undefined) {
    const p = b.provenance as Record<string, unknown>;
    if (typeof p !== 'object' || p === null || typeof p.repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(p.repo)) throw bad('provenance.repo is a repository such as acme/vehicles.');
    if (typeof p.commit !== 'string' || !/^[0-9a-f]{7,40}$/i.test(p.commit)) throw bad('provenance.commit is a commit hash of 7 to 40 characters.');
    if (p.pr !== undefined && (!Number.isInteger(p.pr) || (p.pr as number) < 1)) throw bad('provenance.pr is a pull request number.');
    input.provenance = { repo: p.repo, commit: p.commit, ...(p.pr !== undefined && { pr: p.pr as number }) };
  }
  if (b.promotedFrom !== undefined) {
    const p = b.promotedFrom as Record<string, unknown>;
    if (typeof p !== 'object' || p === null || typeof p.env !== 'string' || !ENVS.includes(p.env) || !Number.isInteger(p.version) || (p.version as number) < 1) throw bad(`promotedFrom is { env: ${ENVS.join(' | ')}, version: a whole number }.`);
    input.promotedFrom = { env: p.env, version: p.version as number };
  }
  if (b.percent !== undefined) {
    if (!Number.isInteger(b.percent) || (b.percent as number) < 1 || (b.percent as number) > 99) throw bad('A rollout share is a whole number from 1 to 99.');
    input.percent = b.percent as number;
  }
  return input;
}

/**
 * Makes a screen live here. The registry checks the screen against this environment's graph and components
 * first, so a screen that would not work here is refused with what is wrong, and nothing is stored.
 */
export async function release(registry: Registry, body: unknown, actor: Actor) {
  const input = read(body);
  const { result, version } = await registry.release(input.file, actor, { ...(input.hash && { hash: input.hash }), ...(input.provenance && { provenance: input.provenance }), ...(input.promotedFrom && { promotedFrom: input.promotedFrom }) }, input.percent ? { percent: input.percent } : undefined);
  return { result, key: version.key, version: version.version, hash: version.hash };
}

/** Moves the live version back to `to`, or to the version live before this one. Nothing is rebuilt. */
export async function rollback(registry: Registry, key: string, to: number | undefined, actor: Actor): Promise<ScreenMeta> {
  const meta = await registry.meta(key);
  if (!meta) throw new RegistryError('NOT_FOUND', `There is no screen "${key}".`);
  let target = to;
  if (target === undefined) {
    const live = await registry.version(key, meta.liveVersion);
    if (!live?.previous) throw bad(`"${key}" has nothing earlier to go back to.`);
    target = live.previous;
  }
  const record = await registry.version(key, target);
  if (!record) throw new RegistryError('NOT_FOUND', `There is no version ${target} of "${key}".`);
  if (record.status === 'retired') throw bad(`"${key}" version ${target} is retired and cannot be made live again.`);
  return registry.publish(key, target, actor, { note: `Rolled back to version ${target}` });
}

/** What is live in this environment, with each version's hash: what a promotion compares and copies. */
export async function liveScreens(registry: Registry, module?: string): Promise<{ key: string; version: number; hash: string }[]> {
  const out: { key: string; version: number; hash: string }[] = [];
  for (const meta of (await registry.list()).sort((a, b) => a.key.localeCompare(b.key))) {
    if (meta.liveVersion === 0 || (module && meta.key.split('.')[0] !== module)) continue;
    const live = await registry.version(meta.key, meta.liveVersion);
    if (live) out.push({ key: meta.key, version: live.version, hash: live.hash });
  }
  return out;
}

/** The screen a file holds, to name its key before a release. */
export const keyOf = (file: unknown) => {
  const parsed = ScreenFile.safeParse(file);
  return parsed.success ? parsed.data.id + (parsed.data.variant ? `~${parsed.data.variant}` : '') : undefined;
};

/** A preview space may be closed by the platform team, or by a team that owns every screen in it (an empty space by anyone who may publish). */
export async function mayDropSpace(space: Registry, namespace: string | undefined): Promise<boolean> {
  return (await space.list()).every((meta) => mayPublish(namespace, meta.key.split('.')[0]!));
}
