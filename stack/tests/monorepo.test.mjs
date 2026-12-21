import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { makeMonorepo, REPOS } from '../scripts/make-monorepo.mjs';
import { studioRepo } from '../scripts/studio-repos.mjs';

// The product can also be kept as one repository, the repos as folders side by side.
const work = mkdtempSync(join(tmpdir(), 'mono-'));
after(() => rmSync(work, { recursive: true, force: true }));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const put = (path, text = 'x\n') => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
};
const commitAll = (dir) => {
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'one');
};

describe('one repository', () => {
  const from = join(work, 'repos');
  for (const name of REPOS) {
    put(join(from, name, 'package.json'), `{"name":"${name}"}\n`);
    put(join(from, name, '.gitignore'), 'node_modules/\n');
    if (name === 'stack') put(join(from, name, 'monorepo', 'README.md'), '# The one repo\n');
    commitAll(join(from, name));
    put(join(from, name, 'node_modules', 'left-behind.js'));
  }

  it('holds every repo as a folder, with the README at the top, one commit and no history of the parts', () => {
    const out = join(work, 'mono');
    makeMonorepo({ dest: out, urlOf: (name) => join(from, name), author: ['-c', 'user.name=t', '-c', 'user.email=t@example.com'] });
    for (const name of REPOS) {
      assert.ok(existsSync(join(out, name, 'package.json')), name);
      assert.ok(!existsSync(join(out, name, '.git')), `${name} keeps no history of its own`);
      assert.ok(!existsSync(join(out, name, 'node_modules')), `${name}: only what is committed`);
    }
    assert.equal(readFileSync(join(out, 'README.md'), 'utf8'), '# The one repo\n');
    assert.equal(git(out, 'rev-list', '--count', 'HEAD'), '1');
    assert.equal(git(out, 'status', '--porcelain'), '');
  });

  it('refuses a folder that already has something in it', () => {
    const out = join(work, 'full');
    put(join(out, 'keep.txt'));
    assert.throws(() => makeMonorepo({ dest: out, urlOf: (name) => join(from, name) }), /not empty/);
    assert.ok(existsSync(join(out, 'keep.txt')));
  });
});

describe('the copy the Studio commits in', () => {
  it('is a clone when the folder is its own repository', () => {
    const source = join(work, 'own');
    put(join(source, 'screens', 'a.json'));
    commitAll(source);
    const dest = join(work, 'own-copy');
    studioRepo(source, dest);
    assert.equal(git(dest, 'log', '-1', '--format=%s'), 'one');
  });

  it('is a new repository with the folder\'s files when it is part of a larger one', () => {
    const source = join(work, 'part');
    put(join(source, 'screens', 'a.json'), 'here\n');
    put(join(source, 'node_modules', 'x.js'));
    put(join(source, '.gitignore'), 'node_modules/\n');
    const dest = join(work, 'part-copy');
    studioRepo(source, dest);
    assert.equal(readFileSync(join(dest, 'screens', 'a.json'), 'utf8'), 'here\n');
    assert.ok(!existsSync(join(dest, 'node_modules')));
    assert.equal(git(dest, 'status', '--porcelain'), '');
    assert.equal(git(dest, 'branch', '--show-current'), 'main');
  });
});
