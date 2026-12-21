import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { useLocalChecksums, withChecksums } from '../scripts/lock-checksums.mjs';

// Each computer builds the platform packages itself, and the bytes (so the checksum) need not be the same as
// on the computer that wrote the lockfile. Only the platform's own packages may be re-pointed.
const sums = { '@garage/cli@0.9.0': 'sha512-local==' };
const npmLock = `${JSON.stringify({ packages: { 'node_modules/@garage/cli': { version: '0.9.0', integrity: 'sha512-theirs==' }, 'node_modules/express': { version: '5.0.0', integrity: 'sha512-express==' } } }, null, 2)}\n`;
const pnpmLock = "packages:\n\n  '@garage/cli@0.9.0':\n    resolution: {integrity: sha512-theirs==}\n    engines: {node: '>=24'}\n\n  express@5.0.0:\n    resolution: {integrity: sha512-express==}\n";

describe('checksums of the platform packages', () => {
  it('npm lockfile: ours change, everyone else\'s stay', () => {
    const out = JSON.parse(withChecksums('package-lock.json', npmLock, sums));
    assert.equal(out.packages['node_modules/@garage/cli'].integrity, 'sha512-local==');
    assert.equal(out.packages['node_modules/express'].integrity, 'sha512-express==');
  });
  it('pnpm lockfile: the same, and nothing else moves', () => {
    assert.equal(withChecksums('pnpm-lock.yaml', pnpmLock, sums), pnpmLock.replace('sha512-theirs==', 'sha512-local=='));
  });
  it('a lockfile that already matches is left byte for byte', () => {
    const same = { '@garage/cli@0.9.0': 'sha512-theirs==' };
    assert.equal(withChecksums('package-lock.json', npmLock, same), npmLock);
    assert.equal(withChecksums('pnpm-lock.yaml', pnpmLock, same), pnpmLock);
  });

  const root = mkdtempSync(join(tmpdir(), 'locks-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  it('changes the lockfiles for a build and puts them back after it', async () => {
    mkdirSync(join(root, 'web'));
    mkdirSync(join(root, 'graph'));
    writeFileSync(join(root, 'web', 'package-lock.json'), npmLock);
    writeFileSync(join(root, 'graph', 'pnpm-lock.yaml'), pnpmLock);
    const asked = [];
    const restore = await useLocalChecksums(root, ['web', 'graph', 'absent'], async (name, version) => (asked.push(`${name}@${version}`), 'sha512-local=='));
    assert.match(readFileSync(join(root, 'web', 'package-lock.json'), 'utf8'), /sha512-local==/);
    assert.match(readFileSync(join(root, 'graph', 'pnpm-lock.yaml'), 'utf8'), /sha512-local==/);
    assert.deepEqual(asked, ['@garage/cli@0.9.0'], 'each package is asked for once');
    restore();
    assert.equal(readFileSync(join(root, 'web', 'package-lock.json'), 'utf8'), npmLock);
    assert.equal(readFileSync(join(root, 'graph', 'pnpm-lock.yaml'), 'utf8'), pnpmLock);
  });
});
