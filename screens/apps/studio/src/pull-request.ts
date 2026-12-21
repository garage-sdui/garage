import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface PullRequestInput {
  /** The repository, such as acme/domain-vehicles. */
  repo: string;
  /** The file in it, such as screens/vehicles/vehicles.help.json. */
  path: string;
  content: string;
  title: string;
  /** What changed and why, from the person who changed it. */
  body: string;
  /** Who, by name: the commit is theirs. */
  author: string;
  key: string;
}

export interface PullRequestWays {
  github?: { token: string; fetch?: typeof fetch; api?: string };
  local?: { reposDir: string };
}

/** The file for a screen: its module's folder, its key, and .json. A screen outside the module is refused. */
export function pathFor(module: { id: string; screensDir: string }, key: string): string {
  if (!new RegExp(`^${module.id}\\.[a-z0-9-]+(~[a-z0-9-]+)?$`).test(key)) throw new Error(`"${key}" is not a screen of the ${module.id} module.`);
  if (!/^(?!.*\.\.)[\w][\w./-]*$/.test(module.screensDir)) throw new Error(`"${module.screensDir}" is not a folder inside the repository.`);
  return `${module.screensDir}/${module.id}/${key}.json`;
}

/** A branch for one change to one screen, made unique by the second. */
export const branchFor = (key: string, now: Date) => `studio/${key.replace(/[^A-Za-z0-9.-]+/g, '-')}-${now.toISOString().slice(0, 19).replace(/[-:T]/g, '')}`;

/**
 * Turns an edit into a pull request on the repository that owns the screen. Studio never writes a screen to a
 * registry: the file goes through review in the team's repo, and a merge releases it. With a GitHub token it opens
 * a real pull request; with a folder of clones (a computer without GitHub) it commits on a new branch there.
 */
export async function openPullRequest(input: PullRequestInput, ways: PullRequestWays, now = new Date()): Promise<{ url: string; branch: string }> {
  const branch = branchFor(input.key, now);
  if (ways.github) return github(input, branch, ways.github);
  if (ways.local) return local(input, branch, ways.local.reposDir);
  throw new Error('Pull requests are not set up here: set STUDIO_GITHUB_TOKEN (a GitHub token that may write to the repositories), or STUDIO_REPOS_DIR (a folder with a clone of each repository).');
}

async function github(input: PullRequestInput, branch: string, way: NonNullable<PullRequestWays['github']>) {
  const call = way.fetch ?? fetch;
  const api = way.api ?? 'https://api.github.com';
  const send = async (method: string, path: string, body?: unknown, allow404 = false) => {
    const response = await call(`${api}/repos/${input.repo}${path}`, {
      method,
      headers: { authorization: `Bearer ${way.token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'garage-studio', ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (response.status === 404 && allow404) return undefined;
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) throw new Error(`GitHub said: ${String(json.message ?? response.status)}`);
    return json;
  };
  const base = String((await send('GET', ''))!.default_branch);
  const sha = String(((await send('GET', `/git/ref/heads/${base}`))!.object as { sha: string }).sha);
  await send('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha });
  const existing = await send('GET', `/contents/${input.path}?ref=${encodeURIComponent(branch)}`, undefined, true);
  await send('PUT', `/contents/${input.path}`, { message: input.title, content: Buffer.from(input.content).toString('base64'), branch, ...(existing?.sha ? { sha: String(existing.sha) } : {}) });
  const pull = await send('POST', '/pulls', { title: input.title, head: branch, base, body: `${input.body}\n\nOpened from Studio by ${input.author}.`.trim() });
  return { url: String(pull!.html_url), branch };
}

function local(input: PullRequestInput, branch: string, reposDir: string) {
  const dir = join(reposDir, input.repo.split('/')[1]!);
  if (!existsSync(join(dir, '.git'))) throw new Error(`There is no clone of ${input.repo} at ${dir}.`);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  if (git('status', '--porcelain')) throw new Error(`The clone of ${input.repo} has changes of its own; commit or discard them first.`);
  const original = git('rev-parse', '--abbrev-ref', 'HEAD');
  git('checkout', '-q', '-b', branch);
  try {
    const file = join(dir, input.path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, input.content);
    git('add', input.path);
    git('-c', `user.name=${input.author}`, '-c', 'user.email=studio@garage.local', 'commit', '-q', '-m', input.title, ...(input.body ? ['-m', input.body] : []));
  } catch (error) {
    // Nothing to commit (the file is as it was) or no way to write it: leave no half-made branch behind.
    git('checkout', '-q', '-f', original);
    git('branch', '-q', '-D', branch);
    throw error;
  }
  git('checkout', '-q', original);
  return { url: `${pathToFileURL(dir).href}#${branch}`, branch };
}
