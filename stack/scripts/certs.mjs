// A company network may re-sign every HTTPS connection with its own root certificate. Containers do not know it, so
// the builds and the local npm registry are given it: the file NODE_EXTRA_CA_CERTS names, or, on a Mac with nothing
// named, the certificates installed in the System keychain (GARAGE_NO_SYSTEM_CA=1 leaves them alone).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const count = (text) => text.split('-----BEGIN CERTIFICATE-----').length - 1;

const systemKeychain = () => {
  const r = spawnSync('security', ['find-certificate', '-a', '-p', '/Library/Keychains/System.keychain'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : '';
};

/** `{ file, count, from }`, or nothing when there is no certificate to add. Throws when the named file is no use. */
export function extraCa({ env = process.env, platform = process.platform, keychain = systemKeychain, outDir }) {
  const named = env.NODE_EXTRA_CA_CERTS;
  if (named) {
    const file = resolve(named);
    if (!existsSync(file)) throw new Error(`NODE_EXTRA_CA_CERTS names ${file}, which is not there.`);
    const found = count(readFileSync(file, 'utf8'));
    if (found === 0) throw new Error(`${file} holds no certificate in PEM form (lines starting -----BEGIN CERTIFICATE-----).`);
    return { file, count: found, from: 'NODE_EXTRA_CA_CERTS' };
  }
  if (platform !== 'darwin' || env.GARAGE_NO_SYSTEM_CA) return undefined;
  const text = keychain();
  if (count(text) === 0) return undefined;
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, 'extra-ca.pem');
  writeFileSync(file, text);
  return { file, count: count(text), from: 'the System keychain' };
}
