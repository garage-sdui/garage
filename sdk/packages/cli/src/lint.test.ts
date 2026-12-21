import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsOf, lint, teamRules } from './lint.js';

const repo = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'lint-'));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
};

describe('finding imports', () => {
  it('reads static, dynamic, side-effect and require imports with their lines', () => {
    const found = importsOf("import a from './a.js';\nexport { b } from '../b.js';\nconst c = await import('./c.js');\nimport './d.js';\nconst e = require('./e.cjs');\n");
    expect(found).toEqual([{ spec: './a.js', line: 1 }, { spec: '../b.js', line: 2 }, { spec: './c.js', line: 3 }, { spec: './d.js', line: 4 }, { spec: './e.cjs', line: 5 }]);
  });
});

describe('a team repo', () => {
  it('passes when the graph and the service only share the platform packages', () => {
    const root = repo({ 'graph/src/server.ts': "import { startSubgraph } from '@garage/subgraph-kit';\nimport { x } from './local.js';", 'service/src/server.ts': "import express from 'express';", 'components/native/Card.tsx': "import { tokens } from '@garage/design-tokens/native';" });
    expect(lint(root, teamRules(root))).toEqual([]);
  });

  it('refuses a graph that imports the service, and a service that imports the graph', () => {
    const root = repo({ 'graph/src/server.ts': "import { db } from '../../service/src/db.js';", 'service/src/server.ts': "import { x } from '../../graph/src/server.js';" });
    const found = lint(root, teamRules(root));
    expect(found.map((f) => f.file).sort()).toEqual(['graph/src/server.ts', 'service/src/server.ts']);
    expect(found.every((f) => f.rule === 'graph-and-service-apart')).toBe(true);
  });

  it('refuses a relative import that leaves the repository, and a platform package a team may not use', () => {
    const root = repo({ 'service/src/a.ts': "import x from '../../../garage-platform/packages/registry/src/index.js';", 'graph/src/b.ts': "import { Registry } from '@garage/registry';" });
    const rules = lint(root, teamRules(root)).map((f) => f.rule).sort();
    expect(rules).toEqual(['platform-packages-a-team-may-use', 'stay-in-the-repo']);
  });

  it('keeps two modules in one repo apart', () => {
    const root = repo({ 'modules/items/index.ts': "import { x } from '../extras/index.js';", 'modules/extras/index.ts': "export const x = 1;" });
    const found = lint(root, teamRules(root));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ file: 'modules/items/index.ts', rule: 'modules-apart' });
  });

  it('does not look inside node_modules, dist or vendor', () => {
    const root = repo({ 'node_modules/x/index.js': "import y from '../../../outside.js';", 'dist/a.js': "import y from '../../outside.js';", 'vendor/b.js': "import y from '../../outside.js';" });
    expect(lint(root, teamRules(root))).toEqual([]);
  });
});

describe('text rules', () => {
  it('reports the line a pattern is found on', () => {
    const root = repo({ 'ui/a.tsx': '<div className="p-md">\n<div className="p-[13px]">' });
    const found = lint(root, { text: [{ name: 'tokens-only', in: 'ui/', extensions: ['.tsx'], pattern: /p-\[[^\]]+\]/, message: 'off the scale' }] });
    expect(found).toEqual([{ file: 'ui/a.tsx', line: 2, rule: 'tokens-only', message: 'off the scale' }]);
  });
});
