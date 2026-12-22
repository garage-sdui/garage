import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'create-garage-domain.mjs');
const made = [];
const workspace = () => {
  const dir = mkdtempSync(join(tmpdir(), 'domains-'));
  made.push(dir);
  return dir;
};
const create = (cwd, ...args) => spawnSync('node', [bin, ...args], { cwd, encoding: 'utf8' });
const files = (dir) => readdirSync(dir).flatMap((n) => (n === '.git' ? [] : statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('create-garage-domain', () => {
  it('asks for a name, and a short lowercase one', () => {
    const cwd = workspace();
    assert.equal(create(cwd).status, 1);
    assert.equal(create(cwd, 'Bad Name').status, 1);
  });

  it('reads the name after an option that takes a value', () => {
    const cwd = workspace();
    const r = create(cwd, '--graph-port', '5800', 'fuel');
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(join(cwd, 'domain-fuel', 'deploy', 'compose.yml'), 'utf8'), /127\.0\.0\.1:5800:5800/);
  });

  for (const flavour of ['node', 'spring']) {
    it(`makes a ${flavour} domain with the name filled in everywhere`, () => {
      const cwd = workspace();
      const r = create(cwd, 'fuel', ...(flavour === 'spring' ? ['--spring'] : []));
      assert.equal(r.status, 0, r.stderr);
      const dir = join(cwd, 'domain-fuel');
      for (const f of files(dir)) {
        const text = readFileSync(f, 'utf8');
        assert.doesNotMatch(text, /__(name|Name|NAME|SERVICE_PORT|GRAPH_PORT|SERVICE_DEBUG_PORT|GRAPH_DEBUG_PORT)__/, `${f} still has a placeholder`);
        assert.doesNotMatch(f, /__name__/, `${f} was not renamed`);
      }
      assert.ok(existsSync(join(dir, '.gitignore')) && existsSync(join(dir, '.npmrc')) && existsSync(join(dir, '.dockerignore')));
      assert.ok(existsSync(join(dir, 'deploy', 'compose.yml')), 'the stack finds the repo by this file');
      assert.ok(existsSync(join(dir, 'screens', 'fuel.home.json')));
      assert.equal(JSON.parse(readFileSync(join(dir, 'garage.config.json'), 'utf8')).team, 'team-fuel');
      assert.equal(JSON.parse(readFileSync(join(dir, 'module.json'), 'utf8')).id, 'fuel');
      assert.match(readFileSync(join(dir, 'deploy', 'compose.yml'), 'utf8'), /garage\/fuel(-publish)?:/);
      // dev and debug: the repo's own files by ${REPO_DOMAIN_FUEL}, and a debugger on the service's port plus 4000.
      const dev = readFileSync(join(dir, 'deploy', 'compose.dev.yml'), 'utf8');
      assert.match(dev, /\$\{REPO_DOMAIN_FUEL\}\/screens/);
      const port = Number(/127\.0\.0\.1:(\d+):\1/.exec(readFileSync(join(dir, 'deploy', 'compose.yml'), 'utf8'))[1]);
      assert.match(dev, new RegExp(`127\\.0\\.0\\.1:${port + 4000}:(9229|5005)`));
      if (flavour === 'spring') assert.ok(existsSync(join(dir, 'src/main/java/dev/garage/fuel/Federation.java')));
      else assert.ok(existsSync(join(dir, 'service/src/server.ts')));
    });
  }

  for (const flavour of ['node', 'spring']) {
    it(`names everything a ${flavour} domain adds to the graph after itself, so two teams never clash`, () => {
      const cwd = workspace();
      create(cwd, 'fuel', ...(flavour === 'spring' ? ['--spring'] : []));
      const dir = join(cwd, 'domain-fuel');
      const schema = readFileSync(join(dir, 'graph', 'schema.graphql'), 'utf8');
      const types = [...schema.matchAll(/^type (\w+)/gm)].map((m) => m[1]).filter((t) => t !== 'Query');
      assert.deepEqual(types, ['FuelItem', 'FuelItemPage']);
      const fields = [...schema.slice(schema.indexOf('type Query')).matchAll(/^  (\w+)/gm)].map((m) => m[1]);
      assert.deepEqual(fields, ['fuelItems']);
      // The first screen asks for that field, and reads its answer by the same name.
      const screen = readFileSync(join(dir, 'screens', 'fuel.home.json'), 'utf8');
      assert.match(screen, /\{ fuelItems\(first: 20/);
      assert.doesNotMatch(screen, /"\/items\//);
    });
  }

  it('gives each new domain its own ports', () => {
    const cwd = workspace();
    create(cwd, 'one');
    create(cwd, 'two');
    const ports = (name) => [...readFileSync(join(cwd, `domain-${name}`, 'deploy', 'compose.yml'), 'utf8').matchAll(/127\.0\.0\.1:(\d+):/g)].map((m) => m[1]);
    const [a, b] = [ports('one'), ports('two')];
    assert.equal(new Set([...a, ...b]).size, a.length + b.length, `${a} and ${b} overlap`);
  });

  it('does not overwrite a repo that is there', () => {
    const cwd = workspace();
    mkdirSync(join(cwd, 'domain-fuel'));
    assert.equal(create(cwd, 'fuel').status, 1);
  });
});
