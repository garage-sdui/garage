import { createHash } from 'node:crypto';
import { compareVersions, isSemver, RENDERER_VERSION } from '@garage/screen-schema';
import type { Registry, ScreenVersion } from './registry.js';

export type Picked = { version: ScreenVersion; viaRollout: boolean } | 'update_required' | undefined;

export interface Viewer {
  sub: string;
  tenant: string;
  renderer?: string | undefined;
  flags: ReadonlySet<string>;
  /** A further test of a version, beyond the renderer: false passes it over, as if the app's renderer were too old for it. */
  accepts?: ((version: ScreenVersion) => boolean) | undefined;
}

/** The same person gets the same answer for the same screen: a share is worked out from who and what. */
export const inShare = (sub: string, key: string, percent: number) => {
  const n = createHash('sha256').update(`${sub}|${key}`).digest().readUInt16BE(0) % 100;
  return n < percent;
};

/**
 * Which version one person gets: the version rolling out if they are in its share and its flag is
 * on; else the live version; if their app is too old for it, the newest older published one it can
 * draw; else "update required".
 */
export async function pickVersion(registry: Registry, key: string, viewer: Viewer): Promise<Picked> {
  const meta = await registry.meta(key);
  if (!meta || (meta.liveVersion === 0 && !meta.rolling)) return undefined;
  const renderer = viewer.renderer && isSemver(viewer.renderer) ? viewer.renderer : RENDERER_VERSION;
  const can = (v: ScreenVersion) => compareVersions(renderer, v.minRenderer) >= 0 && (viewer.accepts?.(v) ?? true);

  if (meta.rolling) {
    const r = meta.rolling;
    const flagOk = !r.flag || viewer.flags.has(r.flag);
    const tenantOk = !r.tenants || r.tenants.includes('*') || r.tenants.includes(viewer.tenant);
    if (flagOk && tenantOk && inShare(viewer.sub, key, r.percent)) {
      const v = await registry.version(key, r.version);
      if (v && v.status !== 'retired' && can(v)) return { version: v, viaRollout: true };
    }
  }
  if (meta.liveVersion === 0) return undefined;
  const live = await registry.version(key, meta.liveVersion);
  if (!live) return undefined;
  if (can(live)) return { version: live, viaRollout: false };
  const older = (await registry.versions(key)).find((v) => v.version < live.version && v.status === 'published' && can(v));
  return older ? { version: older, viaRollout: false } : 'update_required';
}
