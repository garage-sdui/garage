import { createHash, randomBytes } from 'node:crypto';
import { checkScreenFile, minRendererFor, registryKey, ScreenFile, componentTable, type CheckContext, type ScreenFile as ScreenFileT } from '@garage/screen-schema';
import { ConflictError, type Backend } from './backend.js';

export type VersionStatus = 'draft' | 'published' | 'retired';
export type AuditAction = 'create' | 'save' | 'publish' | 'rollout' | 'stop-rollout' | 'rollback' | 'retire' | 'unpublish' | 'delete' | 'put-doc';

export interface Rollout {
  version: number;
  percent: number;
  flag?: string | undefined;
  tenants?: string[] | undefined;
}

export interface ScreenMeta {
  key: string;
  liveVersion: number;
  latestVersion: number;
  rolling?: Rollout | undefined;
  updatedAt: string;
  updatedBy: string;
}

/** Where a release came from: the repository, its commit and the pull request that merged it. */
export interface Provenance {
  repo: string;
  commit: string;
  pr?: number | undefined;
}

export type EnvName = 'local' | 'dev' | 'staging' | 'prod';
export interface RegistryOptions {
  /** Production takes releases only: no screens created or saved there. */
  env?: EnvName | undefined;
}

export interface ScreenVersion {
  key: string;
  version: number;
  file: ScreenFileT;
  status: VersionStatus;
  hash: string;
  minRenderer: string;
  previous?: number | undefined;
  createdAt: string;
  createdBy: string;
  note: string;
  source: 'file' | 'studio';
  owner: string;
  provenance?: Provenance | undefined;
  promotedFrom?: { env: string; version: number } | undefined;
}

export interface AuditEntry {
  key: string;
  at: string;
  by: string;
  action: AuditAction;
  version: number;
  note: string;
  correlationId?: string | undefined;
}

/** A team's namespace is one module id, several separated by commas, or * for the platform team. */
/** An empty namespace may publish nothing: a token that lacks the claim must not get everything. */
export const mayPublish = (ns: string | undefined, module: string) => Boolean(ns) && (ns === '*' || ns!.split(',').includes(module));

type Origin = { provenance?: Provenance | undefined; promotedFrom?: { env: string; version: number } | undefined };

export class RegistryError extends Error {
  constructor(readonly code: 'CONFLICT' | 'NOT_FOUND' | 'INVALID' | 'FORBIDDEN', message: string, readonly problems: string[] = []) {
    super(message);
    this.name = 'RegistryError';
  }
}

const pad = (n: number) => String(n).padStart(10, '0');
const sortKeys = (v: unknown): unknown => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sortKeys(x)])) : v);
export const hashOf = (value: unknown) => `sha256:${createHash('sha256').update(JSON.stringify(sortKeys(value))).digest('hex')}`;

export type DocKind = 'module' | 'profile' | 'graph' | 'components';

export interface Actor {
  by: string;
  correlationId?: string | undefined;
  /** The module this person may publish for. `*` is the platform team. */
  namespace?: string | undefined;
}

/**
 * Versions, the live pointer, rollouts and the change log, on any backend. A saved version never
 * changes. Publishing moves a pointer. Rolling back is publishing an older version.
 */
export class Registry {
  constructor(private backend: Backend, private context: () => Promise<CheckContext> | CheckContext = () => ({}), private options: RegistryOptions = {}) {}

  /** Production takes releases, promotions and rollbacks only; every other way of adding a version is refused there. */
  private notInProd(what: string) {
    if (this.options.env === 'prod') throw new RegistryError('FORBIDDEN', `Production takes releases only; ${what} is not allowed there.`);
  }

  // ---- screens ---------------------------------------------------------------------------

  private pk = (key: string) => `SCREEN#${key}`;

  async meta(key: string): Promise<ScreenMeta | undefined> {
    const item = await this.backend.get(this.pk(key), 'META');
    return item as unknown as ScreenMeta | undefined;
  }
  async list(): Promise<ScreenMeta[]> {
    const items = await this.backend.scan('SCREEN#', 'META');
    return (items as unknown as ScreenMeta[]).sort((a, b) => a.key.localeCompare(b.key));
  }
  async versions(key: string): Promise<ScreenVersion[]> {
    return (await this.backend.query(this.pk(key), 'V#', { reverse: true })) as unknown as ScreenVersion[];
  }
  async version(key: string, version: number): Promise<ScreenVersion | undefined> {
    return (await this.backend.get(this.pk(key), `V#${pad(version)}`)) as unknown as ScreenVersion | undefined;
  }
  async audit(key: string, limit = 50): Promise<AuditEntry[]> {
    return (await this.backend.query(this.pk(key), 'AUDIT#', { reverse: true, limit })) as unknown as AuditEntry[];
  }
  async live(key: string): Promise<ScreenVersion | undefined> {
    const meta = await this.meta(key);
    return meta && meta.liveVersion > 0 ? this.version(key, meta.liveVersion) : undefined;
  }

  private async validate(file: unknown, actor: Actor): Promise<{ file: ScreenFileT; table: ReturnType<typeof componentTable> }> {
    const parsed = ScreenFile.safeParse(file);
    if (!parsed.success) throw new RegistryError('INVALID', 'The screen is not valid.', parsed.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`));
    const ctx = await this.context();
    const module = (await this.getDoc('module', parsed.data.id.split('.')[0]!))?.body as CheckContext['module'];
    const problems = checkScreenFile(parsed.data, { ...ctx, ...(module && { module }) });
    if (problems.length > 0) throw new RegistryError('INVALID', 'The screen did not pass its checks.', problems);
    if (!mayPublish(actor.namespace, parsed.data.id.split('.')[0]!)) {
      throw new RegistryError('FORBIDDEN', `You may publish "${actor.namespace}.*" screens only.`);
    }
    return { file: parsed.data, table: componentTable() };
  }

  private audit1(key: string, actor: Actor, action: AuditAction, version: number, note: string): Item2 {
    const at = new Date().toISOString();
    return { pk: this.pk(key), sk: `AUDIT#${at}#${randomBytes(3).toString('hex')}`, key, at, by: actor.by, action, version, note, ...(actor.correlationId && { correlationId: actor.correlationId }) };
  }

  /** Adds a new screen as version 1, a draft. */
  async create(file: unknown, actor: Actor, note = '', source: 'file' | 'studio' = 'studio'): Promise<ScreenVersion> {
    this.notInProd('creating a screen');
    return this.createRaw(file, actor, note, source);
  }

  private async createRaw(file: unknown, actor: Actor, note: string, source: 'file' | 'studio', extra: Origin = {}): Promise<ScreenVersion> {
    const { file: checked, table } = await this.validate(file, actor);
    const key = registryKey(checked);
    const record = this.record(key, checked, 1, actor, note, source, table, extra);
    const meta: ScreenMeta = { key, liveVersion: 0, latestVersion: 1, updatedAt: record.createdAt, updatedBy: actor.by };
    try {
      await this.backend.write([
        { put: { pk: this.pk(key), sk: 'META', ...meta }, cond: { notExists: true } },
        { put: { pk: this.pk(key), sk: `V#${pad(1)}`, ...record } },
        { put: this.audit1(key, actor, 'create', 1, note) },
      ]);
    } catch (error) {
      if (error instanceof ConflictError) throw new RegistryError('CONFLICT', `The screen "${key}" already exists.`);
      throw error;
    }
    return record;
  }

  private record(key: string, file: ScreenFileT, version: number, actor: Actor, note: string, source: 'file' | 'studio', table: ReturnType<typeof componentTable>, extra: Origin = {}): ScreenVersion {
    return { key, version, file, status: 'draft', hash: hashOf(file), minRenderer: minRendererFor(file.layout, table), createdAt: new Date().toISOString(), createdBy: actor.by, note, source, owner: file.id.split('.')[0]!, ...(extra.provenance && { provenance: extra.provenance }), ...(extra.promotedFrom && { promotedFrom: extra.promotedFrom }) };
  }

  /** Saves a new version as a draft. `baseVersion` is the newest version the editor started from. */
  async save(file: unknown, baseVersion: number, actor: Actor, note = '', source: 'file' | 'studio' = 'studio'): Promise<ScreenVersion> {
    this.notInProd('saving a draft');
    return this.saveRaw(file, baseVersion, actor, note, source);
  }

  private async saveRaw(file: unknown, baseVersion: number, actor: Actor, note: string, source: 'file' | 'studio', extra: Origin = {}): Promise<ScreenVersion> {
    const { file: checked, table } = await this.validate(file, actor);
    const key = registryKey(checked);
    const meta = await this.meta(key);
    if (!meta) throw new RegistryError('NOT_FOUND', `There is no screen "${key}".`);
    if (meta.latestVersion !== baseVersion) throw new RegistryError('CONFLICT', 'Someone saved a newer version. Load it again.');
    const version = meta.latestVersion + 1;
    const record = this.record(key, checked, version, actor, note, source, table, extra);
    try {
      await this.backend.write([
        // Any change to the screen since it was read (a publish too) means this save started from a stale copy.
        { put: { pk: this.pk(key), sk: 'META', ...meta, latestVersion: version, updatedAt: this.stamp(meta.updatedAt), updatedBy: actor.by }, cond: { attr: 'updatedAt', equals: meta.updatedAt } },
        { put: { pk: this.pk(key), sk: `V#${pad(version)}`, ...record } },
        { put: this.audit1(key, actor, 'save', version, note) },
      ]);
    } catch (error) {
      if (error instanceof ConflictError) throw new RegistryError('CONFLICT', 'Someone saved a newer version. Load it again.');
      throw error;
    }
    return record;
  }

  /** Writes all or nothing. A condition that fails means someone else changed the screen first. */
  private async commit(ops: Parameters<Backend['write']>[0]): Promise<void> {
    try {
      await this.backend.write(ops);
    } catch (error) {
      if (error instanceof ConflictError) throw new RegistryError('CONFLICT', 'Someone changed this screen at the same moment. Load it again.');
      throw error;
    }
  }

  /** A time that is always later than the one before it, so a changed screen never looks unchanged. */
  private stamp(previous: string): string {
    const now = new Date().toISOString();
    return now > previous ? now : new Date(new Date(previous).getTime() + 1).toISOString();
  }

  private async mustHave(key: string, version: number) {
    const meta = await this.meta(key);
    const record = await this.version(key, version);
    if (!meta || !record) throw new RegistryError('NOT_FOUND', `There is no version ${version} of "${key}".`);
    return { meta, record };
  }

  private guard(key: string, actor: Actor) {
    if (!mayPublish(actor.namespace, key.split('.')[0]!)) throw new RegistryError('FORBIDDEN', `You may publish "${actor.namespace}.*" screens only.`);
  }

  /** Makes a version live for everyone, or for a share of people. An older version is a rollback. */
  async publish(key: string, version: number, actor: Actor, options: { percent?: number; flag?: string; tenants?: string[]; note?: string } = {}): Promise<ScreenMeta> {
    this.guard(key, actor);
    const { meta, record } = await this.mustHave(key, version);
    if (record.status === 'retired') throw new RegistryError('INVALID', 'A retired version cannot be published.');
    const percent = options.percent ?? 100;
    if (percent < 1 || percent > 100) throw new RegistryError('INVALID', 'The share must be between 1 and 100.');
    const note = options.note ?? '';
    if (percent < 100) {
      if (meta.liveVersion === 0) throw new RegistryError('INVALID', 'Publish a first version to everyone before rolling one out to a share.');
      const rolling: Rollout = { version, percent, ...(options.flag && { flag: options.flag }), ...(options.tenants && { tenants: options.tenants }) };
      const next: ScreenMeta = { ...meta, rolling, updatedAt: this.stamp(meta.updatedAt), updatedBy: actor.by };
      await this.commit([
        { put: { pk: this.pk(key), sk: 'META', ...next }, cond: { attr: 'updatedAt', equals: meta.updatedAt } },
        { put: { ...record, pk: this.pk(key), sk: `V#${pad(version)}`, status: record.status === 'draft' ? 'published' : record.status } },
        { put: this.audit1(key, actor, 'rollout', version, `${percent}% ${note}`.trim()) },
      ]);
      return next;
    }
    const rollback = version < meta.liveVersion;
    const previous = record.previous ?? (meta.liveVersion && meta.liveVersion !== version ? meta.liveVersion : undefined);
    const next: ScreenMeta = { ...meta, liveVersion: version, rolling: undefined, updatedAt: this.stamp(meta.updatedAt), updatedBy: actor.by };
    await this.commit([
      { put: { pk: this.pk(key), sk: 'META', ...next }, cond: { attr: 'updatedAt', equals: meta.updatedAt } },
      { put: { ...record, pk: this.pk(key), sk: `V#${pad(version)}`, status: 'published', ...(previous && { previous }) } },
      { put: this.audit1(key, actor, rollback ? 'rollback' : 'publish', version, note) },
    ]);
    return next;
  }

  async stopRollout(key: string, actor: Actor, note = ''): Promise<ScreenMeta> {
    this.guard(key, actor);
    const meta = await this.meta(key);
    if (!meta?.rolling) throw new RegistryError('INVALID', 'Nothing is rolling out.');
    const next: ScreenMeta = { ...meta, rolling: undefined, updatedAt: this.stamp(meta.updatedAt), updatedBy: actor.by };
    await this.commit([{ put: { pk: this.pk(key), sk: 'META', ...next }, cond: { attr: 'updatedAt', equals: meta.updatedAt } }, { put: this.audit1(key, actor, 'stop-rollout', meta.rolling.version, note) }]);
    return next;
  }

  async retire(key: string, version: number, actor: Actor, note = ''): Promise<void> {
    this.guard(key, actor);
    const { meta, record } = await this.mustHave(key, version);
    if (meta.liveVersion === version || meta.rolling?.version === version) throw new RegistryError('INVALID', 'The live version cannot be retired.');
    // META is written too, so a publish of this version at the same moment conflicts instead of being undone.
    await this.commit([
      { put: { pk: this.pk(key), sk: 'META', ...meta, updatedAt: this.stamp(meta.updatedAt), updatedBy: actor.by }, cond: { attr: 'updatedAt', equals: meta.updatedAt } },
      { put: { ...record, pk: this.pk(key), sk: `V#${pad(version)}`, status: 'retired' } },
      { put: this.audit1(key, actor, 'retire', version, note) },
    ]);
  }

  /** Takes a screen down: nothing is live. Versions are kept. */
  async unpublish(key: string, actor: Actor, note = ''): Promise<void> {
    this.guard(key, actor);
    const meta = await this.meta(key);
    if (!meta || meta.liveVersion === 0) throw new RegistryError('INVALID', 'Nothing is live.');
    await this.commit([
      { put: { pk: this.pk(key), sk: 'META', ...meta, liveVersion: 0, rolling: undefined, updatedAt: this.stamp(meta.updatedAt), updatedBy: actor.by }, cond: { attr: 'updatedAt', equals: meta.updatedAt } },
      { put: this.audit1(key, actor, 'unpublish', meta.liveVersion, note) },
    ]);
  }

  /** Deletes a screen that is not live, with its versions. The change log stays. */
  async remove(key: string, actor: Actor, note = ''): Promise<void> {
    this.notInProd('deleting a screen');
    this.guard(key, actor);
    const meta = await this.meta(key);
    if (!meta) throw new RegistryError('NOT_FOUND', `There is no screen "${key}".`);
    if (meta.liveVersion !== 0) throw new RegistryError('INVALID', 'Take the screen down before deleting it.');
    const versions = await this.versions(key);
    // One transaction holds at most 100 items: the versions, the screen's own record and the log entry.
    if (versions.length > 97) throw new RegistryError('INVALID', `This screen has ${versions.length} versions, too many to delete in one step. Retire the old ones first.`);
    await this.commit([
      ...versions.map((v) => ({ del: { pk: this.pk(key), sk: `V#${pad(v.version)}` } })),
      // If anyone changed the screen since it was read (a publish, a save), nothing is deleted.
      { del: { pk: this.pk(key), sk: 'META' }, cond: { attr: 'updatedAt', equals: meta.updatedAt } },
      { put: this.audit1(key, actor, 'delete', meta.latestVersion, note) },
    ]);
  }

  /**
   * A release: the screen as it is in a repository (or as another environment has it), made live here. The
   * same content already live changes nothing ('same'); content an older version holds makes that version live
   * again ('live'); anything else is a new published version ('created'). With `rollout`, a version that is
   * new to this environment goes to a share of people first. `from.hash`, when given, must be the file's hash:
   * a promotion copies exactly what was tested.
   */
  async release(file: unknown, actor: Actor, from: Origin & { hash?: string | undefined } = {}, rollout?: { percent: number }): Promise<{ result: 'created' | 'live' | 'same'; version: ScreenVersion }> {
    const { file: checked } = await this.validate(file, actor);
    const hash = hashOf(checked);
    if (from.hash !== undefined && from.hash !== hash) throw new RegistryError('INVALID', 'The file is not the one that was meant to be released: its hash differs.', [`expected ${from.hash}, got ${hash}`]);
    const key = registryKey(checked);
    const note = from.promotedFrom ? `Promoted from ${from.promotedFrom.env} version ${from.promotedFrom.version}` : from.provenance ? `Released from ${from.provenance.repo} ${from.provenance.commit.slice(0, 7)}` : 'Released';
    const meta = await this.meta(key);
    if (meta) {
      const held = (await this.versions(key)).filter((v) => v.hash === hash);
      const existing = held.find((v) => v.status !== 'retired');
      if (existing) {
        // A share for a version that is not live yet: the same share again changes nothing, another share moves it.
        const share = rollout && rollout.percent < 100 && meta.liveVersion > 0 && meta.liveVersion !== existing.version ? rollout.percent : undefined;
        if (share !== undefined) {
          if (meta.rolling?.version === existing.version && meta.rolling.percent === share) return { result: 'same', version: existing };
          await this.publish(key, existing.version, actor, { percent: share, note });
          return { result: 'live', version: (await this.version(key, existing.version))! };
        }
        if (meta.liveVersion === existing.version && !meta.rolling) return { result: 'same', version: existing };
        await this.publish(key, existing.version, actor, { note });
        return { result: 'live', version: (await this.version(key, existing.version))! };
      }
      if (held[0]) throw new RegistryError('INVALID', `"${key}" version ${held[0].version} holds this content and is retired, so it cannot be released again.`);
    }
    const extra: Origin = { ...(from.provenance && { provenance: from.provenance }), ...(from.promotedFrom && { promotedFrom: from.promotedFrom }) };
    try {
      const record = meta ? await this.saveRaw(checked, meta.latestVersion, actor, note, 'file', extra) : await this.createRaw(checked, actor, note, 'file', extra);
      await this.publish(key, record.version, actor, { note, ...(rollout && meta && meta.liveVersion > 0 && rollout.percent < 100 && { percent: rollout.percent }) });
      return { result: 'created', version: (await this.version(key, record.version))! };
    } catch (error) {
      if (error instanceof RegistryError && error.code === 'CONFLICT') return this.release(file, actor, from, rollout);
      throw error;
    }
  }

  // ---- documents: modules, profiles, graphs ----------------------------------

  private dpk = (kind: DocKind, id: string) => `${kind.toUpperCase()}#${id}`;

  async putDoc(kind: DocKind, id: string, body: unknown, actor: Actor, attempt = 1): Promise<number> {
    const pk = this.dpk(kind, id);
    const latest = (await this.backend.query(pk, 'V#', { reverse: true, limit: 1 }))[0];
    const hash = hashOf(body);
    if (latest && latest.hash === hash) return Number(String(latest.sk).slice(2));
    const version = latest ? Number(String(latest.sk).slice(2)) + 1 : 1;
    const at = new Date().toISOString();
    try {
      await this.commit([
      // Two teams publishing the same document at once get the same number; the second one is told to try again.
      { put: { pk, sk: `V#${pad(version)}`, kind, id, body, hash, at, by: actor.by }, cond: { notExists: true } },
      { put: { pk, sk: 'META', kind, id, version, at, by: actor.by } },
      { put: this.audit1(`${kind}:${id}`, actor, 'put-doc', version, '') },
      ]);
    } catch (error) {
      // Two writers with the same number: the second one reads again. If the first stored the same document, that is the answer.
      if (error instanceof RegistryError && error.code === 'CONFLICT' && attempt < 3) return this.putDoc(kind, id, body, actor, attempt + 1);
      throw error;
    }
    return version;
  }
  async getDoc<T = unknown>(kind: DocKind, id: string): Promise<{ body: T; version: number; at: string; by: string } | undefined> {
    const latest = (await this.backend.query(this.dpk(kind, id), 'V#', { reverse: true, limit: 1 }))[0];
    return latest ? { body: latest.body as T, version: Number(String(latest.sk).slice(2)), at: latest.at as string, by: latest.by as string } : undefined;
  }
  async docs<T = unknown>(kind: DocKind): Promise<{ id: string; body: T; version: number }[]> {
    const ids = (await this.backend.partitions(`${kind.toUpperCase()}#`)).map((pk) => pk.slice(kind.length + 1));
    const out: { id: string; body: T; version: number }[] = [];
    for (const id of ids) {
      const doc = await this.getDoc<T>(kind, id);
      if (doc) out.push({ id, body: doc.body, version: doc.version });
    }
    return out;
  }
  async docHistory(kind: DocKind, id: string) {
    return (await this.backend.query(this.dpk(kind, id), 'V#', { reverse: true })).map((i) => ({ version: Number(String(i.sk).slice(2)), at: i.at as string, by: i.by as string, hash: i.hash as string }));
  }
}

type Item2 = { pk: string; sk: string } & Record<string, unknown>;
