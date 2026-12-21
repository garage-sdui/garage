export const ENV_NAMES = ['dev', 'staging', 'prod'] as const;
export type EnvName = (typeof ENV_NAMES)[number];

export interface ResolvedEnv {
  name: EnvName;
  /** The screen service of that environment. */
  screens: string;
  /** Its identity service, when it is not the one the command line already uses. */
  identity: string | undefined;
}

/** Where an environment is: `environments` in garage.config.json, or GARAGE_ENV_<NAME>_URL (and _IDENTITY_URL). */
export function resolveEnv(name: string, config: { environments?: Record<string, string> }, env: Record<string, string | undefined>): ResolvedEnv {
  if (!(ENV_NAMES as readonly string[]).includes(name)) throw new Error(`"${name}" is not an environment. Use one of: ${ENV_NAMES.join(', ')}.`);
  const upper = name.toUpperCase();
  const screens = env[`GARAGE_ENV_${upper}_URL`] ?? config.environments?.[name];
  if (!screens) throw new Error(`Where is "${name}"? Add it to "environments" in garage.config.json, or set GARAGE_ENV_${upper}_URL.`);
  return { name: name as EnvName, screens: screens.replace(/\/+$/, ''), identity: env[`GARAGE_ENV_${upper}_IDENTITY_URL`] };
}

/** The repository, commit and pull request a release came from: a GitHub run says so; else git does. */
export function provenanceFrom(env: Record<string, string | undefined>, git: (args: string[]) => string | undefined): { repo: string; commit: string; pr?: number } | undefined {
  if (env.GITHUB_REPOSITORY && env.GITHUB_SHA) {
    const pr = /^refs\/pull\/(\d+)\//.exec(env.GITHUB_REF ?? '')?.[1];
    return { repo: env.GITHUB_REPOSITORY, commit: env.GITHUB_SHA, ...(pr && { pr: Number(pr) }) };
  }
  const remote = git(['remote', 'get-url', 'origin']);
  const repo = remote ? /[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(remote.trim())?.[1] : undefined;
  const commit = git(['rev-parse', 'HEAD'])?.trim();
  return repo && commit ? { repo, commit } : undefined;
}

/** The first word after the command that is not a flag or the value of one: `promote --from dev vehicles.help` is vehicles.help. */
export function firstArgument(args: readonly string[], valueFlags: readonly string[]): string | undefined {
  for (let i = 1; i < args.length; i += 1) {
    const word = args[i]!;
    if (word.startsWith('--')) {
      if (valueFlags.includes(word.slice(2))) i += 1;
      continue;
    }
    return word;
  }
  return undefined;
}

/** The same rule as the registry's PREVIEW_SPACE: pr-123, or a lower-case slug of 3 to 31 characters. */
const SPACE = /^(pr-[0-9]{1,6}|(?!pr-|off$)[a-z][a-z0-9-]{1,29}[a-z0-9])$/;

/** A preview space name made from anything, such as a branch name. Undefined only when there is nothing to make it from. */
export function safeSpace(name: string): string | undefined {
  let s = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!s) return undefined;
  if ((/^pr-/.test(s) && !/^pr-[0-9]{1,6}$/.test(s)) || s === 'off') s = `x-${s}`;
  if (!/^[a-z]/.test(s)) s = `p-${s}`;
  s = s.slice(0, 31).replace(/-+$/, '');
  if (s.length < 3) s = `p-${s}`;
  return SPACE.test(s) ? s : undefined;
}

/** The space for this run: the pull request (domain-vehicles-pr-7) in a pull request run, else the branch. */
export function defaultSpace(env: Record<string, string | undefined>, git: (args: string[]) => string | undefined): string | undefined {
  const pr = /^refs\/pull\/(\d+)\//.exec(env.GITHUB_REF ?? '')?.[1];
  if (pr && Number(pr) <= 999_999) {
    // Pull request numbers are counted for each repository, so the repository is part of the name: two teams' pull request 3 are two spaces.
    const repo = env.GITHUB_REPOSITORY?.split('/')[1];
    return repo ? safeSpace(`${repo}-pr-${Number(pr)}`) : `pr-${Number(pr)}`;
  }
  const branch = env.GITHUB_HEAD_REF || git(['branch', '--show-current'])?.trim();
  return branch ? safeSpace(branch) : undefined;
}
