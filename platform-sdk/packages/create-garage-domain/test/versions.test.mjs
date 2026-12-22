import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// A new team's repo must install on a computer whose registry has only the packages as they are now.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const current = Object.fromEntries(readdirSync(join(root, '..')).flatMap((dir) => {
  const file = join(root, '..', dir, 'package.json');
  if (!existsSync(file)) return [];
  const { name, version } = JSON.parse(readFileSync(file, 'utf8'));
  return [[name, version]];
}));

describe('the templates', () => {
  for (const template of ['node', 'spring']) {
    it(`${template}: asks for the current version of every platform package`, () => {
      const json = JSON.parse(readFileSync(join(root, 'templates', template, 'package.json'), 'utf8'));
      for (const [name, range] of Object.entries({ ...json.dependencies, ...json.devDependencies })) {
        if (name.startsWith('@garage/')) assert.equal(range, `^${current[name]}`, name);
      }
    });
  }
});
