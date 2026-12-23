/** The renderer and its components are versioned with semver. A new component or prop raises it. */
export const RENDERER_VERSION = '1.2.0';
/** Versions still in use, oldest first. Every screen is checked against each. */
export const SUPPORTED_RENDERERS = ['1.0.0', '1.1.0', '1.2.0'] as const;

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
export const isSemver = (value: string) => SEMVER.test(value);

export function compareVersions(a: string, b: string): number {
  const pa = SEMVER.exec(a)?.slice(1).map(Number);
  const pb = SEMVER.exec(b)?.slice(1).map(Number);
  if (!pa || !pb) throw new Error(`Not a version: ${pa ? b : a}`);
  for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
  return 0;
}
