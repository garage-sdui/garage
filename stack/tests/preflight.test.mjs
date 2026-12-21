import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { preflight } from '../scripts/preflight.mjs';

// What would stop a long build is said in seconds, with what to do about it.
const fine = (urls) => Object.fromEntries(urls.map((url) => [url, 'ok']));
const failing = (code) => (urls) => Object.fromEntries(urls.map((url) => [url, code]));
const computer = (over = {}) => ({ node: 'v24.1.0', ca: undefined, dockerRunning: () => true, gitThere: () => true, pull: () => true, fromHere: fine, fromContainer: fine, ...over });
const run = (over) => preflight(computer(over));

describe('the check before a build', () => {
  it('says nothing is wrong when nothing is', async () => {
    assert.deepEqual(await run(), []);
  });

  it('asks for Docker to be started, and does not go on to probe with it', async () => {
    let probed = false;
    const problems = await run({ dockerRunning: () => false, fromContainer: () => ((probed = true), {}) });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /Docker is not running/);
    assert.equal(probed, false);
  });

  it('wants Node 24 or newer, and git', async () => {
    assert.match((await run({ node: 'v20.11.0' })).join(), /Node 24/);
    assert.match((await run({ gitThere: () => false })).join(), /git/i);
  });

  it('on a network that inspects HTTPS, with no certificate, says how to get one', async () => {
    const [problem, ...rest] = await run({ fromHere: failing('SELF_SIGNED_CERT_IN_CHAIN') });
    assert.deepEqual(rest, []);
    assert.match(problem, /inspects HTTPS/);
    assert.match(problem, /NODE_EXTRA_CA_CERTS/);
    assert.match(problem, /security find-certificate/);
  });

  it('with a certificate that does not work, says the file lacks the right one', async () => {
    const [problem] = await run({ ca: { file: '/x/corp.pem', from: 'NODE_EXTRA_CA_CERTS' }, fromHere: failing('UNABLE_TO_GET_ISSUER_CERT_LOCALLY') });
    assert.match(problem, /corp\.pem/);
    assert.match(problem, /does not contain/);
  });

  it('notices when this computer is fine but a container is not', async () => {
    const [problem] = await run({ fromContainer: failing('SELF_SIGNED_CERT_IN_CHAIN') });
    assert.match(problem, /container/);
    assert.match(problem, /NODE_EXTRA_CA_CERTS/);
  });

  it('names an address that cannot be reached at all, once for each', async () => {
    const problems = await run({ fromContainer: (urls) => ({ ...fine(urls), [urls[0]]: 'ENOTFOUND' }) });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /ENOTFOUND/);
    assert.match(problems[0], /GARAGE_SKIP_PREFLIGHT=1/);
  });

  it('tries every address the build downloads from', async () => {
    let asked = [];
    await run({ fromContainer: (urls) => ((asked = urls), fine(urls)) });
    for (const host of ['registry.npmjs.org', 'dl-cdn.alpinelinux.org', 'repo.maven.apache.org']) assert.ok(asked.some((url) => url.includes(host)), host);
  });

  it('says at once when an image cannot be fetched', async () => {
    const [problem] = await run({ pull: (image) => !image.startsWith('ghcr.io') });
    assert.match(problem, /ghcr\.io/);
  });
});
