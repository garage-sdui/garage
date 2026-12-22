/** One live screen in one environment: its version there, and the hash that says what is in it. */
export interface LiveEntry {
  key: string;
  version: number;
  hash: string;
}

export interface DiffLine {
  key: string;
  status: 'same' | 'changed' | 'only-from' | 'only-to';
  from?: LiveEntry;
  to?: LiveEntry;
}

/** Version numbers differ between environments; hashes do not. Same hash means same screen. */
export function diffLive(from: readonly LiveEntry[], to: readonly LiveEntry[]): DiffLine[] {
  const a = new Map(from.map((entry) => [entry.key, entry]));
  const b = new Map(to.map((entry) => [entry.key, entry]));
  return [...new Set([...a.keys(), ...b.keys()])].sort().map((key): DiffLine => {
    const x = a.get(key);
    const y = b.get(key);
    if (x && y) return { key, status: x.hash === y.hash ? 'same' : 'changed', from: x, to: y };
    return x ? { key, status: 'only-from', from: x } : { key, status: 'only-to', to: y! };
  });
}

/** The screens a promotion copies: those the target lacks or has differently. Nothing the source lacks is touched. */
export const planPromotion = (source: readonly LiveEntry[], target: readonly LiveEntry[]): string[] =>
  diffLive(source, target).filter((line) => line.status === 'changed' || line.status === 'only-from').map((line) => line.key);

export interface RolloutState {
  liveVersion: number;
  latestVersion: number;
  rolling?: { version: number; percent: number } | undefined;
}

export type RolloutPlan = { action: 'publish'; version: number; percent: number } | { action: 'stop' } | { error: string };

/**
 * What `garage rollout` does: send the version that is rolling out to a wider share (100 makes it live for
 * everyone), or stop it so everyone is back on the live version. A version that is not rolling must be named.
 */
export function planRollout(state: RolloutState, options: { percent?: number | undefined; stop?: boolean | undefined; version?: number | undefined }): RolloutPlan {
  if (options.stop && options.percent !== undefined) return { error: 'Use --percent or --stop, not both.' };
  if (options.stop) return state.rolling ? { action: 'stop' } : { error: 'Nothing is rolling out.' };
  if (options.percent === undefined) return { error: 'Say how far: --percent 1 to 100, or --stop.' };
  if (!Number.isInteger(options.percent) || options.percent < 1 || options.percent > 100) return { error: 'A share is a whole number from 1 to 100.' };
  const version = options.version ?? state.rolling?.version;
  if (version === undefined) return { error: 'Nothing is rolling out. Say which version to roll out: --version N' };
  return { action: 'publish', version, percent: options.percent };
}
