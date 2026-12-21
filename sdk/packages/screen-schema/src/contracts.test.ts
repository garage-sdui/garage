import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkContracts, coreIds, loadContracts } from '@garage/contracts';
import { components } from './components.js';
import { coreContracts } from './core-contracts.js';

const coreDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'contracts', 'core');

describe('core contracts', () => {
  it('core contracts match the Zod table', () => {
    const made = coreContracts();
    expect(made.map((c) => c.id).sort()).toEqual(Object.keys(components).map((k) => `core.${k}.v1`).sort());
    const files = readdirSync(coreDir).filter((f) => f.endsWith('.json'));
    expect(files.sort()).toEqual(made.map((c) => `${c.id.split('.')[1]}.v1.json`).sort());
    for (const c of made) {
      const onDisk = JSON.parse(readFileSync(join(coreDir, `${c.id.split('.')[1]}.v1.json`), 'utf8'));
      expect(onDisk, `${c.id} is out of date: run pnpm contracts:gen`).toEqual(JSON.parse(JSON.stringify(c)));
    }
  });
  it('the bundled set is valid and has the core and the domain contracts', () => {
    const all = loadContracts();
    expect(checkContracts(all)).toEqual([]);
    expect(all.some((c) => c.id === 'core.Card.v1')).toBe(true);
    expect(all.some((c) => c.id === 'vehicles.VinCard.v1')).toBe(true);
  });
  it('coreIds lists every core component and nothing else', () => {
    expect(coreIds()).toEqual(Object.keys(components).map((k) => `core.${k}.v1`).sort());
  });
});
