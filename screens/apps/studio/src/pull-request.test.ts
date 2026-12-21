import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { branchFor, openPullRequest, pathFor } from './pull-request';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
let dirs: string[] = [];
afterEach(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); dirs = []; });
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'studio-pr-')); dirs.push(d); return d; };

const module = { id: 'vehicles', repo: 'acme/domain-vehicles', screensDir: 'screens' };
const input = { repo: 'acme/domain-vehicles', path: 'screens/vehicles/vehicles.help.json', content: '{"id":"vehicles.help"}\n', title: 'Change vehicles.help', body: 'A shorter heading', author: 'Vera', key: 'vehicles.help' };

describe('where a screen file goes', () => {
  it('is the module folder, the key and .json', () => {
    expect(pathFor(module, 'vehicles.help')).toBe('screens/vehicles/vehicles.help.json');
    expect(pathFor(module, 'vehicles.detail~manager')).toBe('screens/vehicles/vehicles.detail~manager.json');
    expect(pathFor({ ...module, screensDir: 'ui/screens' }, 'vehicles.help')).toBe('ui/screens/vehicles/vehicles.help.json');
  });
  it('refuses a screen outside the module', () => {
    expect(() => pathFor(module, 'upkeep.list')).toThrow(/vehicles/);
    expect(() => pathFor(module, '../etc.passwd')).toThrow();
    expect(() => pathFor({ ...module, screensDir: '../x' }, 'vehicles.help')).toThrow();
  });
  it('names a branch from the screen and the time', () => {
    expect(branchFor('vehicles.detail~manager', new Date('2026-12-19T07:05:09Z'))).toBe('studio/vehicles.detail-manager-20261219070509');
  });
});

describe('opening a pull request', () => {
  it('local mode commits on a new branch and leaves the main one alone', async () => {
    const reposDir = temp();
    const repo = join(reposDir, 'domain-vehicles');
    mkdirSync(join(repo, 'screens', 'vehicles'), { recursive: true });
    git(reposDir, 'init', '-q', '-b', 'main', 'domain-vehicles');
    writeFileSync(join(repo, 'screens', 'vehicles', 'vehicles.help.json'), '{"old":true}\n');
    git(repo, 'add', '.');
    git(repo, '-c', 'user.name=T', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'first');
    const out = await openPullRequest(input, { local: { reposDir } });
    expect(out.branch).toMatch(/^studio\/vehicles\.help-\d{14}$/);
    expect(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(readFileSync(join(repo, 'screens', 'vehicles', 'vehicles.help.json'), 'utf8').replace(/\r\n/g, '\n')).toBe('{"old":true}\n');
    expect(git(repo, 'show', `${out.branch}:screens/vehicles/vehicles.help.json`)).toBe('{"id":"vehicles.help"}');
    expect(git(repo, 'log', '-1', '--format=%an|%s', out.branch)).toBe('Vera|Change vehicles.help');
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(out.url).toContain('domain-vehicles');
  });

  it('local mode leaves no branch behind when the commit fails, and a second change in the same minute is another branch', async () => {
    const reposDir = temp();
    const repo = join(reposDir, 'domain-vehicles');
    mkdirSync(join(repo, 'screens', 'vehicles'), { recursive: true });
    git(reposDir, 'init', '-q', '-b', 'main', 'domain-vehicles');
    writeFileSync(join(repo, 'screens', 'vehicles', 'vehicles.help.json'), '{"id":"vehicles.help"}\n');
    git(repo, 'add', '.');
    git(repo, '-c', 'user.name=T', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'first');
    await expect(openPullRequest(input, { local: { reposDir } })).rejects.toThrow();
    expect(git(repo, 'branch', '--list', 'studio/*')).toBe('');
    expect(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    const one = await openPullRequest({ ...input, content: '{"a":1}\n' }, { local: { reposDir } }, new Date('2026-12-19T07:05:09Z'));
    const two = await openPullRequest({ ...input, content: '{"a":2}\n' }, { local: { reposDir } }, new Date('2026-12-19T07:05:10Z'));
    expect(one.branch).not.toBe(two.branch);
  });

  it('local mode says so when the repository is not there', async () => {
    await expect(openPullRequest(input, { local: { reposDir: temp() } })).rejects.toThrow(/domain-vehicles/);
  });

  it('github mode sends one commit and one pull request', async () => {
    const calls: { method: string; url: string; body?: Record<string, unknown> }[] = [];
    const answers: Record<string, unknown> = {
      'GET /repos/acme/domain-vehicles': { default_branch: 'main' },
      'GET /repos/acme/domain-vehicles/git/ref/heads/main': { object: { sha: 'base123' } },
      'POST /repos/acme/domain-vehicles/git/refs': {},
      'GET /repos/acme/domain-vehicles/contents/screens/vehicles/vehicles.help.json': { sha: 'file456' },
      'PUT /repos/acme/domain-vehicles/contents/screens/vehicles/vehicles.help.json': {},
      'POST /repos/acme/domain-vehicles/pulls': { html_url: 'https://github.com/acme/domain-vehicles/pull/9' },
    };
    const fetcher = (async (url: string, init: { method?: string; body?: string } = {}) => {
      const path = new URL(url).pathname;
      const method = init.method ?? 'GET';
      calls.push({ method, url: path, ...(init.body && { body: JSON.parse(init.body) as Record<string, unknown> }) });
      const key = `${method} ${path}`;
      return key in answers ? new Response(JSON.stringify(answers[key]), { status: 200 }) : new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;
    const out = await openPullRequest(input, { github: { token: 't0ken', fetch: fetcher } });
    expect(out.url).toBe('https://github.com/acme/domain-vehicles/pull/9');
    expect(calls.map((c) => `${c.method} ${c.url.replace('/repos/acme/domain-vehicles', '')}`)).toEqual(['GET ', 'GET /git/ref/heads/main', 'POST /git/refs', 'GET /contents/screens/vehicles/vehicles.help.json', 'PUT /contents/screens/vehicles/vehicles.help.json', 'POST /pulls']);
    expect(calls[2]!.body).toMatchObject({ sha: 'base123' });
    expect(String(calls[2]!.body!.ref)).toMatch(/^refs\/heads\/studio\/vehicles\.help-\d{14}$/);
    expect(calls[4]!.body).toMatchObject({ sha: 'file456', message: 'Change vehicles.help', content: Buffer.from('{"id":"vehicles.help"}\n').toString('base64') });
    expect(calls[5]!.body).toMatchObject({ title: 'Change vehicles.help', base: 'main' });
    expect(String(calls[5]!.body!.body)).toContain('A shorter heading');
    expect(String(calls[5]!.body!.body)).toContain('Vera');
  });

  it('github mode says what GitHub said when it refuses', async () => {
    const fetcher = (async () => new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 })) as unknown as typeof fetch;
    await expect(openPullRequest(input, { github: { token: 'x', fetch: fetcher } })).rejects.toThrow(/Bad credentials/);
  });

  it('is not set up when neither way is configured', async () => {
    await expect(openPullRequest(input, {})).rejects.toThrow(/STUDIO_GITHUB_TOKEN/);
  });
});
