import { describe, expect, it } from 'vitest';
import { diffLive, planPromotion, planRollout, type LiveEntry } from './promote.js';
import { defaultSpace, firstArgument, provenanceFrom, resolveEnv, safeSpace } from './environments.js';

const e = (key: string, hash: string, version = 1): LiveEntry => ({ key, version, hash });

describe('what differs between two environments', () => {
  const dev = [e('vehicles.detail', 'sha256:b', 3), e('vehicles.list', 'sha256:a', 2), e('vehicles.new', 'sha256:n')];
  const staging = [e('vehicles.detail', 'sha256:old', 2), e('vehicles.list', 'sha256:a', 1), e('vehicles.gone', 'sha256:g')];

  it('diffLive says same, changed, and only in one', () => {
    expect(diffLive(dev, staging)).toEqual([
      { key: 'vehicles.detail', status: 'changed', from: dev[0], to: staging[0] },
      { key: 'vehicles.gone', status: 'only-to', to: staging[2] },
      { key: 'vehicles.list', status: 'same', from: dev[1], to: staging[1] },
      { key: 'vehicles.new', status: 'only-from', from: dev[2] },
    ]);
  });

  it('planPromotion copies only what is changed or missing', () => {
    expect(planPromotion(dev, staging)).toEqual(['vehicles.detail', 'vehicles.new']);
  });

  it('planPromotion copies nothing when every hash matches', () => {
    expect(planPromotion(staging.slice(1, 2), [e('vehicles.list', 'sha256:a', 9)])).toEqual([]);
    expect(planPromotion([], staging)).toEqual([]);
  });
});

describe('where an environment is', () => {
  const config = { environments: { dev: 'http://dev.example/screens', prod: 'http://prod.example/screens' } };

  it('reads the address from the config, and lets a variable override it', () => {
    expect(resolveEnv('dev', config, {})).toEqual({ name: 'dev', screens: 'http://dev.example/screens', identity: undefined });
    expect(resolveEnv('dev', config, { GARAGE_ENV_DEV_URL: 'http://x', GARAGE_ENV_DEV_IDENTITY_URL: 'http://id' })).toEqual({ name: 'dev', screens: 'http://x', identity: 'http://id' });
  });

  it('refuses an environment that is not named, or has no address', () => {
    expect(() => resolveEnv('moon', config, {})).toThrow(/dev, staging, prod/);
    expect(() => resolveEnv('staging', config, {})).toThrow(/staging/);
    expect(resolveEnv('staging', config, { GARAGE_ENV_STAGING_URL: 'http://s' }).screens).toBe('http://s');
  });
});

describe('where a release came from', () => {
  const none = () => undefined;
  it('reads a GitHub run', () => {
    expect(provenanceFrom({ GITHUB_REPOSITORY: 'acme/vehicles', GITHUB_SHA: 'abc1234def', GITHUB_REF: 'refs/pull/7/merge' }, none)).toEqual({ repo: 'acme/vehicles', commit: 'abc1234def', pr: 7 });
    expect(provenanceFrom({ GITHUB_REPOSITORY: 'acme/vehicles', GITHUB_SHA: 'abc1234def', GITHUB_REF: 'refs/heads/main' }, none)).toEqual({ repo: 'acme/vehicles', commit: 'abc1234def' });
  });
  it('else asks git, for an https or an ssh remote', () => {
    const git = (remote: string) => (args: string[]) => (args[0] === 'rev-parse' ? '0123abc4567' : remote);
    expect(provenanceFrom({}, git('https://github.com/acme/vehicles.git'))).toEqual({ repo: 'acme/vehicles', commit: '0123abc4567' });
    expect(provenanceFrom({}, git('git@github.com:acme/vehicles.git'))).toEqual({ repo: 'acme/vehicles', commit: '0123abc4567' });
  });
  it('is nothing when it cannot be known', () => {
    expect(provenanceFrom({}, none)).toBeUndefined();
    expect(provenanceFrom({}, () => 'not a remote')).toBeUndefined();
  });
});

describe('the screen or module a command is about', () => {
  const valued = ['from', 'to', 'env', 'percent', 'rollout'];
  it('is the first word that is not a flag or a flag value, wherever it stands', () => {
    expect(firstArgument(['promote', '--from', 'dev', '--to', 'staging', 'vehicles.help'], valued)).toBe('vehicles.help');
    expect(firstArgument(['promote', 'vehicles', '--from', 'dev', '--to', 'staging'], valued)).toBe('vehicles');
    expect(firstArgument(['rollback', 'vehicles.detail', '--env', 'prod'], valued)).toBe('vehicles.detail');
  });
  it('is nothing when there is none, and a flag without a value does not swallow the next word', () => {
    expect(firstArgument(['diff', '--from', 'dev', '--to', 'prod'], valued)).toBeUndefined();
    expect(firstArgument(['promote', '--dry-run', 'vehicles'], valued)).toBe('vehicles');
  });
});

const SPACE = /^(pr-[0-9]{1,6}|(?!pr-|off$)[a-z][a-z0-9-]{1,29}[a-z0-9])$/;
describe('preview space names', () => {
  it('safe space from branch', () => {
    expect(safeSpace('feature/New Help!')).toBe('feature-new-help');
    expect(safeSpace('main')).toBe('main');
    expect(safeSpace('pr-5-fix')).toBe('x-pr-5-fix');
    expect(safeSpace('123')).toBe('p-123');
    expect(safeSpace('off')).toBe('x-off');
    expect(safeSpace('')).toBeUndefined();
    expect(safeSpace('???')).toBeUndefined();
  });
  it('every name it makes is one the registry accepts, however long or odd the branch', () => {
    for (const branch of ['a', 'ab', 'Z', 'feature/' + 'long-'.repeat(20), '---x---', 'ünïcode-branch', 'PR-77', 'pr-9999999', 'release/1.2.3']) {
      const space = safeSpace(branch);
      expect(space, branch).toBeDefined();
      expect(SPACE.test(space!), `${branch} -> ${space}`).toBe(true);
    }
  });
  it('is the pull request number in a pull request run, else the branch', () => {
    const git = (args: string[]) => (args[0] === 'branch' ? 'feat/new-help\n' : undefined);
    expect(defaultSpace({ GITHUB_REF: 'refs/pull/7/merge' }, git)).toBe('pr-7');
    expect(defaultSpace({ GITHUB_REF: 'refs/pull/7/merge', GITHUB_REPOSITORY: 'acme/domain-vehicles' }, git)).toBe('domain-vehicles-pr-7');
    expect(defaultSpace({ GITHUB_REF: 'refs/pull/3/merge', GITHUB_REPOSITORY: 'acme/domain-parts' }, git)).not.toBe(defaultSpace({ GITHUB_REF: 'refs/pull/3/merge', GITHUB_REPOSITORY: 'acme/domain-vehicles' }, git));
    expect(defaultSpace({ GITHUB_HEAD_REF: 'feat/Other' }, git)).toBe('feat-other');
    expect(defaultSpace({}, git)).toBe('feat-new-help');
    expect(defaultSpace({}, () => undefined)).toBeUndefined();
  });
});

describe('widening or stopping a rollout', () => {
  const rolling = { liveVersion: 3, latestVersion: 4, rolling: { version: 4, percent: 10 } };
  const settled = { liveVersion: 3, latestVersion: 4 };

  it('moves the version that is rolling out to a new share, or to everyone', () => {
    expect(planRollout(rolling, { percent: 50 })).toEqual({ action: 'publish', version: 4, percent: 50 });
    expect(planRollout(rolling, { percent: 100 })).toEqual({ action: 'publish', version: 4, percent: 100 });
  });
  it('stops it', () => {
    expect(planRollout(rolling, { stop: true })).toEqual({ action: 'stop' });
  });
  it('needs a version when nothing is rolling, and says what is wrong when it cannot', () => {
    expect(planRollout(settled, { percent: 25, version: 4 })).toEqual({ action: 'publish', version: 4, percent: 25 });
    expect(planRollout(settled, { percent: 25 })).toEqual({ error: 'Nothing is rolling out. Say which version to roll out: --version N' });
    expect(planRollout(settled, { stop: true })).toEqual({ error: 'Nothing is rolling out.' });
    expect(planRollout(rolling, {})).toEqual({ error: 'Say how far: --percent 1 to 100, or --stop.' });
    expect(planRollout(rolling, { percent: 0 })).toEqual({ error: 'A share is a whole number from 1 to 100.' });
    expect(planRollout(rolling, { percent: 150 })).toEqual({ error: 'A share is a whole number from 1 to 100.' });
    expect(planRollout(rolling, { percent: 2.5 })).toEqual({ error: 'A share is a whole number from 1 to 100.' });
    expect(planRollout(rolling, { percent: 50, stop: true })).toEqual({ error: 'Use --percent or --stop, not both.' });
  });
});
