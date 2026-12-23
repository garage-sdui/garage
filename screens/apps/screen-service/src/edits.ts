import { hashOf, RegistryError, type Actor, type Registry } from '@garage/registry';
import { registryKey, ScreenFile, type ModuleFile } from '@garage/screen-schema';

const bad = (message: string, problems: string[] = []) => new RegistryError('INVALID', message, problems);

/** How far a version goes: a share of people, only while a flag is on, only some businesses, and why. */
export function publishOptions(body: unknown): { percent?: number; flag?: string; tenants?: string[]; note: string } {
  const { percent, flag, tenants, note } = (body ?? {}) as Record<string, unknown>;
  // A share is 1 to 100. An empty or zero share used to be dropped, which published to everyone.
  const share = percent === undefined || percent === null || percent === '' ? undefined : Number(percent);
  if (share !== undefined && (!Number.isInteger(share) || share < 1 || share > 100)) throw bad('A rollout share is a whole number from 1 to 100.');
  return { ...(share !== undefined && { percent: share }), ...(flag ? { flag: String(flag) } : {}), ...(Array.isArray(tenants) && { tenants: tenants.map(String) }), note: String(note ?? '') };
}

/**
 * An edit made in the Studio, published without a pull request: saved as the next version, then made live (or
 * rolled out to a share). `baseVersion` is the newest version the editor started from, 0 for a new screen, so an
 * edit never lands on top of one its author has not seen. Production refuses it: it takes releases only.
 */
export async function publishEdit(registry: Registry, key: string, body: unknown, actor: Actor): Promise<{ key: string; version: number }> {
  const { file, baseVersion } = (body ?? {}) as { file?: unknown; baseVersion?: unknown };
  const base = Number(baseVersion);
  if (typeof baseVersion !== 'number' || !Number.isInteger(base) || base < 0) throw bad('baseVersion is the newest version the edit started from, or 0 for a new screen.');
  // Everything that can be refused is, before the version is stored.
  const options = publishOptions(body);
  const parsed = ScreenFile.safeParse(file);
  if (!parsed.success) throw bad('The screen is not valid.', parsed.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`));
  if (registryKey(parsed.data) !== key) throw bad(`This file is the screen "${registryKey(parsed.data)}", not "${key}". The id cannot change; make a new screen instead.`);
  const live = await registry.live(key);
  if (live && base === (await registry.meta(key))?.latestVersion && live.hash === hashOf(parsed.data)) throw bad(`Nothing changed: this is what version ${live.version} already shows.`);
  if (!live && (options.percent ?? 100) < 100) throw bad('Publish a first version to everyone before rolling one out to a share.');
  const saved = base === 0 ? await createListed(registry, parsed.data, actor, options.note) : await registry.save(file, base, actor, options.note);
  await registry.publish(key, saved.version, actor, options);
  return { key, version: saved.version };
}

/** A new screen must be in its module's list, which a team's repo keeps in module.json. Added here, and taken back if the screen is refused. */
async function createListed(registry: Registry, file: ScreenFile, actor: Actor, note: string) {
  const id = file.id.split('.')[0]!;
  const module = (await registry.getDoc<ModuleFile>('module', id))?.body;
  if (!module || module.screens.includes(file.id)) return registry.create(file, actor, note);
  await registry.putDoc('module', id, { ...module, screens: [...module.screens, file.id] }, actor);
  try {
    return await registry.create(file, actor, note);
  } catch (error) {
    await registry.putDoc('module', id, module, actor);
    throw error;
  }
}
