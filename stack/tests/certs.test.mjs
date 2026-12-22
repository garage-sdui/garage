import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { extraCa } from '../scripts/certs.mjs';

// A company network may re-sign every HTTPS connection with its own root certificate. The builds are given it.
const work = mkdtempSync(join(tmpdir(), 'certs-'));
after(() => rmSync(work, { recursive: true, force: true }));
const CERT = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';
const none = () => '';
const find = (over) => extraCa({ env: {}, platform: 'linux', keychain: none, outDir: join(work, 'out'), ...over });

describe('the certificate the builds are given', () => {
  it('is the file NODE_EXTRA_CA_CERTS names', () => {
    const file = join(work, 'corp.pem');
    writeFileSync(file, CERT + CERT);
    assert.deepEqual(find({ env: { NODE_EXTRA_CA_CERTS: file } }), { file, count: 2, from: 'NODE_EXTRA_CA_CERTS' });
  });
  it('a file that is missing or holds no certificate is said at once, not after a long build', () => {
    assert.throws(() => find({ env: { NODE_EXTRA_CA_CERTS: join(work, 'absent.pem') } }), /absent\.pem/);
    const file = join(work, 'not.pem');
    writeFileSync(file, 'binary');
    assert.throws(() => find({ env: { NODE_EXTRA_CA_CERTS: file } }), /PEM/);
  });
  it('on a Mac with nothing named, is what the company installed in the System keychain', () => {
    const found = find({ platform: 'darwin', keychain: () => CERT });
    assert.equal(found.from, 'the System keychain');
    assert.equal(found.count, 1);
    assert.equal(readFileSync(found.file, 'utf8'), CERT);
  });
  it('can be told to leave the keychain alone', () => {
    assert.equal(find({ platform: 'darwin', keychain: () => CERT, env: { GARAGE_NO_SYSTEM_CA: '1' } }), undefined);
  });
  it('is nothing where there is none', () => {
    assert.equal(find({}), undefined);
    assert.equal(find({ platform: 'darwin' }), undefined);
  });
});

// Every build that downloads must take the certificate, in the repos here and in the ones the scaffolder makes.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const folders = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'node_modules').map((e) => join(dir, e.name)) : []);
const places = [...folders(root), ...folders(join(root, 'platform-sdk', 'packages', 'create-garage-domain', 'templates'))];
const downloads = /\b(npm ci|npm install|pnpm install|apk add|mvn )/;

describe('every image that downloads', () => {
  const dockerfiles = places.map((p) => join(p, 'Dockerfile')).filter(existsSync);
  it('is looked for in the right places', () => assert.ok(dockerfiles.length >= 8, dockerfiles.join(', ')));
  for (const file of dockerfiles) {
    const name = file.slice(root.length + 1).replaceAll('\\', '/');
    it(`${name}: takes the certificate before its first download`, () => {
      const text = readFileSync(file, 'utf8').replace(/^\s*#.*$/gm, '');
      const first = text.search(downloads);
      if (first < 0) return;
      assert.ok(text.indexOf('id=extra_ca') >= 0 && text.indexOf('id=extra_ca') < first, 'no certificate step before the download');
    });
    it(`${name}: its image script passes the certificate`, () => {
      assert.match(readFileSync(join(dirname(file), 'scripts', 'image.mjs'), 'utf8'), /id=extra_ca/);
    });
  }
});
