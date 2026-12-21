// Checks that fail in seconds what would otherwise fail after a long build: is Docker there, can a build reach the
// places it downloads from, and, on a network that inspects HTTPS, is the certificate the right one.
// GARAGE_SKIP_PREFLIGHT=1 skips it; `node scripts/stack.mjs check` runs it on its own.
import { spawnSync } from 'node:child_process';

/** Where the builds and the local npm registry download from. */
export const URLS = ['https://registry.npmjs.org/', 'https://dl-cdn.alpinelinux.org/alpine/', 'https://repo.maven.apache.org/maven2/'];
/** Images from somewhere other than Docker Hub: a network may allow one and not the other. */
export const IMAGES = ['node:24-alpine', 'ghcr.io/apollographql/router:v2.19.2'];

const CERT = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/;
const MAC_STEPS = [
  'Put your company certificates in one PEM file. On a Mac:',
  '    security find-certificate -a -p /Library/Keychains/System.keychain > "$HOME/corp-ca.pem"',
  'then, in this same terminal:',
  '    export NODE_EXTRA_CA_CERTS="$HOME/corp-ca.pem"',
  'and run this command again.',
].join('\n    ');

const hostOf = (url) => new URL(url).host;

/**
 * What is wrong, in words, each with what to do. An empty list means the build can go on. The other arguments
 * are how to look at this computer, so that the judging can be tested without one.
 */
export async function preflight({ node, ca, dockerRunning, gitThere, pull, fromHere, fromContainer }) {
  const problems = [];
  if (Number(node.replace(/^v/, '').split('.')[0]) < 24) problems.push(`Node 24 or newer is needed; this is ${node}.`);
  if (!gitThere()) problems.push('git was not found. Install it and open a new terminal.');
  if (!dockerRunning()) return [...problems, 'Docker is not running. Start Docker Desktop (or Colima), then run this again.'];
  for (const image of IMAGES) if (!pull(image)) problems.push(`The image ${image} could not be fetched. The network may block ${image.includes('/') ? image.split('/')[0] : 'Docker Hub'}. Allow it, then run this again.`);

  const unreachable = (results, where) => Object.entries(results).filter(([, code]) => code !== 'ok' && !CERT.test(code)).map(([url, code]) => `${where} cannot reach ${hostOf(url)} (${code}). Check the network, VPN or proxy. To go on anyway: GARAGE_SKIP_PREFLIGHT=1`);
  const refused = (results) => Object.entries(results).find(([, code]) => CERT.test(code));

  const here = await fromHere(URLS);
  const hereRefused = refused(here);
  if (hereRefused) {
    const [url, code] = hereRefused;
    return [...problems, ca
      ? `This computer cannot verify ${hostOf(url)} even with ${ca.file} (${code}). The file does not contain the certificate your network uses: export its root certificate as PEM, add it to the file, and set NODE_EXTRA_CA_CERTS to the file.`
      : `This network inspects HTTPS: ${hostOf(url)} fails with ${code}. The build would stop at its first download, after a long wait.\n    ${MAC_STEPS}`];
  }

  const inside = await fromContainer(URLS);
  const insideRefused = refused(inside);
  if (insideRefused) {
    const [url, code] = insideRefused;
    return [...problems, `This computer can reach ${hostOf(url)}, but a container cannot verify it (${code}). ${ca ? `${ca.file} lacks the certificate used inside Docker: add it to the file and set NODE_EXTRA_CA_CERTS to it.` : `Docker needs the certificate too.\n    ${MAC_STEPS}`}`];
  }
  const down = unreachable(here, 'This computer');
  return [...problems, ...(down.length > 0 ? down : unreachable(inside, 'A container'))];
}

// ---- looking at this computer ---------------------------------------------------------------

/** A small program that asks each address and prints what happened. Any answer, even "not found", is reached. */
const probe = (urls) => `Promise.all(${JSON.stringify(urls)}.map((u) => fetch(u, { signal: AbortSignal.timeout(10000) }).then(() => [u, 'ok'], (e) => [u, e.cause?.code || e.code || e.name]))).then((r) => console.log(JSON.stringify(Object.fromEntries(r))))`;
const resultsOf = (r, urls) => {
  try {
    return JSON.parse(String(r.stdout).trim().split('\n').pop());
  } catch {
    // The probe itself did not run (a time-out, Docker in trouble): not a verdict on any address.
    return Object.fromEntries(urls.map((url) => [url, `no answer: ${String(r.stderr || r.error?.message || '').trim().split('\n').pop().slice(0, 120)}`]));
  }
};
const docker = (args, options = {}) => spawnSync('docker', args, { encoding: 'utf8', timeout: 120_000, ...options });

export const fromHereOnThisComputer = (urls) => resultsOf(spawnSync(process.execPath, ['-e', probe(urls)], { encoding: 'utf8', timeout: 30_000, env: process.env }), urls);

/** The same from inside a container, the way a build sees it. `extra` are further arguments for `docker run`. */
export const fromContainerWith = (ca, extra = []) => (urls) => {
  const mount = ca ? ['-v', `${ca.file.replace(/\\/g, '/')}:/ca.pem:ro`, '-e', 'NODE_EXTRA_CA_CERTS=/ca.pem'] : [];
  return resultsOf(docker(['run', '--rm', ...extra, ...mount, IMAGES[0], 'node', '-e', probe(urls)]), urls);
};

export const thisComputer = (ca) => ({
  node: process.version,
  ca,
  dockerRunning: () => docker(['info']).status === 0,
  gitThere: () => spawnSync('git', ['--version']).status === 0,
  pull: (image) => docker(['image', 'inspect', image]).status === 0 || docker(['pull', image], { stdio: 'inherit', timeout: 600_000 }).status === 0,
  fromHere: fromHereOnThisComputer,
  fromContainer: fromContainerWith(ca),
});
