// Promotion between environments, on this computer: dev is the usual screen service; staging and production run
// with `node scripts/stack.mjs up --envs`. Uses the team command line from domain-vehicles, as a team's CI does.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const URLS = { dev: 'http://127.0.0.1:5410', staging: 'http://127.0.0.1:5411', prod: 'http://127.0.0.1:5412' };
const IDENTITY = process.env.IDENTITY ?? 'http://127.0.0.1:5430';
const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'domain-vehicles');
const cli = join(repo, 'node_modules', '@garage', 'cli', 'dist', 'cli.js');
// A screen the vehicles module lists. Dev gets its own file back at the end, so nothing else sees the test.
const KEY = 'vehicles.help';
const original = JSON.parse(readFileSync(join(repo, 'screens', 'vehicles', 'vehicles.help.json'), 'utf8'));

const up = async (url) => (await fetch(`${url}/ready`).catch(() => ({ ok: false }))).ok;
const missing = (await up(URLS.staging)) && (await up(URLS.prod)) ? false : 'staging and production are not running: node scripts/stack.mjs up --envs';
const cliMissing = existsSync(cli) ? false : 'the team command line is not installed in domain-vehicles (npm install there)';
const skip = missing || cliMissing || false;

const run = Date.now();
const file = (title) => ({ ...original, title: `${title} ${run}` });
let bearer;
const token = async () => (bearer ??= (await (await fetch(`${IDENTITY}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'team-vehicles', secret: 'local-team-secret' }) })).json()).token);
const api = async (env, method, path, body) => {
  const r = await fetch(`${URLS[env]}/registry${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${await token()}` }, ...(body && { body: JSON.stringify(body) }) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
// Never block while the command runs: a blocked test cannot notice that a server closed an idle connection, and then reuses it.
const garage = async (...args) => {
  try {
    return (await promisify(execFile)('node', [cli, ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, GARAGE_TEAM_SECRET: 'local-team-secret' } })).stdout;
  } catch (error) {
    return `${error.stdout ?? ''}${error.stderr ?? ''}EXIT ${error.code}`;
  }
};
const liveOf = async (env) => (await api(env, 'GET', '/live?module=vehicles')).json.screens?.find((s) => s.key === KEY);
const versionsOf = async (env) => (await api(env, 'GET', `/screens/${KEY}`)).json.versions ?? [];

describe('environments', { skip }, () => {
  // Production keeps every version it was given (it refuses to delete one), so a run starts and ends with the screen taken down there.
  const takeDown = async () => {
    for (const env of ['staging', 'prod']) await api(env, 'POST', `/screens/${KEY}/unpublish`, {});
  };
  before(takeDown);
  after(async () => {
    await takeDown();
    for (const env of ['staging']) await api(env, 'DELETE', `/screens/${KEY}?note=test`);
    await api('dev', 'POST', '/releases', { file: original });
  });

  it('knows which environment each service is', async () => {
    for (const [env, url] of Object.entries(URLS)) assert.equal((await api(env, 'GET', '/live')).json.env, env, url);
  });

  it('releases to dev with where it came from, and the same file again changes nothing', async () => {
    const f = file('Env demo one');
    const first = await api('dev', 'POST', '/releases', { file: f, provenance: { repo: 'acme/vehicles', commit: 'abc1234', pr: 7 } });
    assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.equal(first.json.result, 'created');
    const again = await api('dev', 'POST', '/releases', { file: f, hash: first.json.hash });
    assert.equal(again.json.result, 'same');
    assert.equal((await versionsOf('dev')).find((v) => v.hash === first.json.hash).provenance.commit, 'abc1234');
  });

  it('shows what staging lacks, and promotes it with the same hash', async () => {
    assert.match(await garage('diff', '--from', 'dev', '--to', 'staging', 'vehicles'), /\+ vehicles\.help/);
    const out = await garage('promote', '--from', 'dev', '--to', 'staging', KEY);
    assert.match(out, /vehicles\.help: live in staging/, out);
    const dev = await liveOf('dev');
    const staging = await liveOf('staging');
    assert.equal(staging.hash, dev.hash);
    assert.equal((await versionsOf('staging')).find((v) => v.hash === dev.hash).promotedFrom.env, 'dev');
    assert.equal(await liveOf('prod'), undefined, 'production has not got it yet');
    assert.match(await garage('promote', '--from', 'dev', '--to', 'staging', KEY), /Nothing to promote/);
  });

  it('promotes staging to production, which takes releases only', async () => {
    const out = await garage('promote', '--from', 'staging', '--to', 'prod', KEY);
    assert.match(out, /live in prod/, out);
    assert.equal((await liveOf('prod')).hash, (await liveOf('dev')).hash);
    // There is no way to make or save a screen by hand, here or anywhere: a merge releases it.
    assert.equal((await api('prod', 'POST', '/screens', { file: file('Typed in production') })).status, 404);
    assert.equal((await api('prod', 'POST', `/screens/${KEY}/save`, { file: file('Typed in production'), baseVersion: 1 })).status, 404);
    assert.equal((await api('prod', 'DELETE', `/screens/${KEY}`)).status, 403, 'and a version in production is never deleted');
  });

  it('rolls production back without touching staging, and refuses a retired version', async () => {
    const firstHash = (await liveOf('prod')).hash;
    const second = await api('dev', 'POST', '/releases', { file: file('Env demo two') });
    assert.equal(second.json.result, 'created');
    await garage('promote', '--from', 'dev', '--to', 'staging', KEY);
    await garage('promote', '--from', 'staging', '--to', 'prod', KEY);
    assert.equal((await liveOf('prod')).hash, second.json.hash);
    const back = await garage('rollback', KEY, '--env', 'prod');
    assert.match(back, /is back on version \d+/, back);
    assert.equal((await liveOf('prod')).hash, firstHash);
    assert.equal((await liveOf('staging')).hash, second.json.hash, 'staging keeps the new version');
    const liveVersion = (await api('prod', 'GET', `/screens/${KEY}`)).json.meta.liveVersion;
    assert.equal((await api('prod', 'POST', `/screens/${KEY}/retire`, { version: liveVersion })).status, 422, 'the live version cannot be retired');
    const other = (await versionsOf('prod')).find((v) => v.version !== liveVersion && v.status !== 'retired');
    assert.equal((await api('prod', 'POST', `/screens/${KEY}/retire`, { version: other.version })).status, 200);
    const refused = await garage('rollback', KEY, '--env', 'prod', '--to', String(other.version));
    assert.match(refused, new RegExp(`version ${other.version} is retired`), refused);
  });

  it('rolls a promotion out to a share, widens it, stops another, and leaves live alone until told', async () => {
    const meta = async (env) => (await api(env, 'GET', `/screens/${KEY}`)).json.meta;
    const hashes = async (env) => Object.fromEntries((await versionsOf(env)).map((v) => [v.version, v.hash]));
    const base = await api('dev', 'POST', '/releases', { file: file('Rollout base') });
    await garage('promote', '--from', 'dev', '--to', 'staging', KEY);
    const stagingBase = (await meta('staging')).liveVersion;
    const next = await api('dev', 'POST', '/releases', { file: file('Rollout next') });
    const out = await garage('promote', '--from', 'dev', '--to', 'staging', '--percent', '50', KEY);
    assert.match(out, /rolling out to 50% in staging/, out);
    let m = await meta('staging');
    assert.equal(m.liveVersion, stagingBase, 'everyone is still on the old version');
    assert.equal(m.rolling.percent, 50);
    assert.equal((await hashes('staging'))[m.rolling.version], next.json.hash);
    assert.match(await garage('rollout', KEY, '--env', 'staging', '--percent', '90'), /rolling out to 90%/);
    assert.equal((await meta('staging')).rolling.percent, 90);
    assert.match(await garage('rollout', KEY, '--env', 'staging', '--percent', '100'), /is live for everyone/);
    m = await meta('staging');
    assert.equal(m.rolling, undefined);
    assert.equal((await hashes('staging'))[m.liveVersion], next.json.hash);
    // A second rollout, stopped: everyone stays where they were.
    await api('dev', 'POST', '/releases', { file: file('Rollout last') });
    await garage('promote', '--from', 'dev', '--to', 'staging', '--percent', '10', KEY);
    const live = (await meta('staging')).liveVersion;
    assert.ok((await meta('staging')).rolling, 'a rollout is on');
    assert.match(await garage('rollout', KEY, '--env', 'staging', '--stop'), /the rollout is stopped/);
    m = await meta('staging');
    assert.equal(m.rolling, undefined);
    assert.equal(m.liveVersion, live);
    assert.match(await garage('rollout', KEY, '--env', 'staging', '--stop'), /Nothing is rolling out/);
    void base;
  });

  it('has no preview spaces in production, and lets a team close only its own space', async () => {
    const f = file('Preview test');
    assert.equal((await api('prod', 'POST', '/previews/demo-prod/screens', { file: f })).status, 403);
    assert.equal((await api('prod', 'DELETE', '/previews/demo-prod')).status, 403);
    assert.equal((await api('dev', 'POST', '/previews/demo-owned/screens', { file: f })).status, 200);
    const upkeep = (await (await fetch(`${IDENTITY}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'team-upkeep', secret: 'local-team-secret' }) })).json()).token;
    const other = await fetch(`${URLS.dev}/registry/previews/demo-owned`, { method: 'DELETE', headers: { authorization: `Bearer ${upkeep}` } });
    assert.equal(other.status, 403, "another team may not close a team's space");
    assert.equal((await api('dev', 'DELETE', '/previews/demo-owned')).json.removed > 0, true);
  });

  it('does not give an app that lacks a component the version of a screen that says it is essential', async () => {
    const space = 'demo-essential';
    const f = file('Essential test');
    const card = { type: 'vehicles.VinCard', props: { vin: 'X' } };
    const withCard = (essential) => ({ ...f, layout: { ...f.layout, elements: { ...f.layout.elements, card: { ...card, ...(essential && { essential: true }) }, [f.layout.root]: { ...f.layout.elements[f.layout.root], children: [...(f.layout.elements[f.layout.root].children ?? []), 'card'] } } } });
    const person = (await (await fetch(`${IDENTITY}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person: 'dana' }) })).json()).token;
    const view = async (components) => (await (await fetch('http://127.0.0.1:5400/graphql', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${person}` }, body: JSON.stringify({ query: 'query($id: ID!, $ctx: ClientContext!) { screen(id: $id, ctx: $ctx) { layout } }', variables: { id: KEY, ctx: { app: 'garage-web', platform: 'web', rendererVersion: '1.1.0', components, preview: space } } }) })).json());
    const CORE = ['core.Stack.v1', 'core.Text.v1', 'core.Card.v1', 'core.Heading.v1', 'core.Details.v1'];
    try {
      assert.equal((await api('dev', 'POST', `/previews/${space}/screens`, { file: withCard(false) })).status, 200);
      assert.equal((await view(CORE)).data.screen.layout.elements.card.type, 'Text', 'not essential: the fallback is shown');
      assert.equal((await api('dev', 'POST', `/previews/${space}/screens`, { file: withCard(true) })).status, 200);
      // The newest version is passed over, as for an app whose renderer is too old: the app gets the version before it (the one with the fallback).
      const without = await view(CORE);
      assert.equal(without.errors, undefined);
      assert.equal(without.data.screen.layout.elements.card.type, 'Text', 'essential: an app without the card is given the older version, not the one that needs it');
      assert.equal((await view([...CORE, 'vehicles.VinCard.v1'])).data.screen.layout.elements.card.type, 'vehicles.VinCard');
    } finally {
      await api('dev', 'DELETE', `/previews/${space}`);
    }
  });

  it('refuses a promotion whose file does not match its hash, and one that would not work there', async () => {
    const bad = await api('staging', 'POST', '/releases', { file: file('x'), hash: `sha256:${'0'.repeat(64)}` });
    assert.equal(bad.status, 422);
    const query = await api('staging', 'POST', '/releases', { file: { ...file('Needs a field'), query: 'query { nothingLikeThis }' } });
    assert.equal(query.status, 422, JSON.stringify(query.json));
  });
});
