import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { measure, overBudget, readBudget } from './check-domain-size.mjs';

const KB = 1024;

describe('which teams are over their size budget', () => {
  it('nobody when every folder fits', () => {
    expect(overBudget({ vehicles: 3 * KB, upkeep: 5 * KB }, { default: 20 * KB })).toEqual([]);
  });
  it('a team over the default, named with both sizes and where to ask for more', () => {
    const [problem, ...rest] = overBudget({ vehicles: 25 * KB }, { default: 20 * KB });
    expect(rest).toEqual([]);
    expect(problem).toContain('vehicles');
    expect(problem).toContain('25.0 KB');
    expect(problem).toContain('20.0 KB');
    expect(problem).toContain('domains.budget.json');
  });
  it('a team with its own number is held to that one', () => {
    expect(overBudget({ vehicles: 25 * KB, upkeep: 25 * KB }, { default: 20 * KB, teams: { vehicles: 30 * KB } })).toHaveLength(1);
  });
  it('exactly the budget is fine', () => {
    expect(overBudget({ vehicles: 20 * KB }, { default: 20 * KB })).toEqual([]);
  });
});

describe('the budget file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'budget-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const write = (body) => {
    const path = join(dir, `b${Math.random()}.json`);
    writeFileSync(path, body);
    return path;
  };
  it('reads a default and per-team numbers', () => {
    expect(readBudget(write('{"default": 1000, "teams": {"vehicles": 2000}}'))).toEqual({ default: 1000, teams: { vehicles: 2000 } });
  });
  it('is not needed: a missing file gives the built-in default', () => {
    expect(readBudget(join(dir, 'nope.json')).default).toBeGreaterThan(0);
  });
  it('refuses a number that is not a positive whole number', () => {
    expect(() => readBudget(write('{"default": -1}'))).toThrow(/default/);
    expect(() => readBudget(write('{"default": 10, "teams": {"vehicles": "big"}}'))).toThrow(/vehicles/);
  });
});

describe('measuring a team folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'domains-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const team = (name, files) => {
    mkdirSync(join(root, name), { recursive: true });
    for (const [file, body] of Object.entries(files)) writeFileSync(join(root, name, file), body);
  };
  team('small', { 'A.tsx': "import { View } from 'react-native';\nexport const A = () => <View />;\n" });
  // Random text does not compress, so this folder is big however it is gzipped.
  const noise = Array.from({ length: 6000 }, () => Math.random().toString(36).slice(2)).join('');
  team('big', { 'Data.ts': `export const data = ${JSON.stringify(noise)};\n` });
  team('tested', { 'A.ts': 'export const a = 1;\n', 'A.test.ts': `export const t = ${JSON.stringify(noise)};\n`, 'A.stories.tsx': `export const s = ${JSON.stringify(noise)};\n` });
  team('empty', {});

  it('counts the gzipped size of what a team ships', async () => {
    const sizes = await measure(root);
    expect(sizes.small).toBeGreaterThan(0);
    expect(sizes.small).toBeLessThan(2 * KB);
    expect(sizes.big).toBeGreaterThan(20 * KB);
  });
  it('leaves out tests and stories, which are not shipped', async () => {
    expect((await measure(root)).tested).toBeLessThan(KB);
  });
  it('does not count the platform: react and @garage packages stay outside', async () => {
    team('platform', { 'P.tsx': "import React from 'react';\nimport { tokens } from '@garage/design-tokens';\nexport const P = () => <div>{String(tokens)}</div>;\n" });
    expect((await measure(root)).platform).toBeLessThan(KB);
  });
  it('a team with no code is zero', async () => {
    expect((await measure(root)).empty).toBe(0);
  });
  it('a missing domains folder is no teams', async () => {
    expect(await measure(join(root, 'nowhere'))).toEqual({});
  });
});
