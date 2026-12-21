import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/**
 * Boundary lint: who may import whom, and a few style rules, without a lint tool to install.
 * A rule looks at each import of each file and says what is wrong, or says nothing.
 */
export interface ImportRule {
  name: string;
  /** Which files the rule is about: a path inside the repo, such as `graph/` or `packages/screen-schema/`. */
  in: string;
  /** `spec` is what was written; `target` is the path it points at, from the repo's root, when it is a relative import. */
  check(spec: string, target: string | undefined, file: string): string | undefined;
}
export interface TextRule {
  name: string;
  in: string;
  /** Files to read, by extension. */
  extensions: string[];
  pattern: RegExp;
  message: string;
}
export interface Finding { file: string; line: number; rule: string; message: string }

const SOURCE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SKIP = new Set(['node_modules', 'dist', 'dist-web', '.next', '.generated', '.git', 'vendor', '.expo', 'coverage', 'test-results', '.data']);

function walk(root: string, dir = root, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(root, full, out);
    else out.push(full);
  }
  return out;
}

const IMPORT = /(?:^|[\s;])(?:import|export)\s[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]|(?:^|[\s;(])import\s*\(\s*['"]([^'"]+)['"]\s*\)|(?:^|[\s;])import\s+['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Every module name or path a file imports, with its line. Comments and strings that only look like imports can be wrongly found; the rules are written so that is harmless. */
export function importsOf(source: string): { spec: string; line: number }[] {
  const found: { spec: string; line: number }[] = [];
  for (const match of source.matchAll(IMPORT)) {
    const spec = match[1] ?? match[2] ?? match[3] ?? match[4];
    if (!spec) continue;
    found.push({ spec, line: source.slice(0, match.index ?? 0).split('\n').length + (match[0].startsWith('\n') ? 1 : 0) });
  }
  return found;
}

const rel = (root: string, path: string) => relative(root, path).split(sep).join('/');

export function lint(root: string, rules: { imports?: ImportRule[]; text?: TextRule[] }): Finding[] {
  const findings: Finding[] = [];
  for (const full of walk(root)) {
    const path = rel(root, full);
    const importRules = (rules.imports ?? []).filter((r) => path.startsWith(r.in));
    const textRules = (rules.text ?? []).filter((r) => path.startsWith(r.in) && r.extensions.some((e) => path.endsWith(e)));
    if (importRules.length === 0 && textRules.length === 0) continue;
    const source = readFileSync(full, 'utf8');
    if (SOURCE.test(path)) {
      for (const { spec, line } of importsOf(source)) {
        const target = spec.startsWith('.') ? rel(root, resolve(dirname(full), spec)) : undefined;
        for (const rule of importRules) {
          const message = rule.check(spec, target, path);
          if (message) findings.push({ file: path, line, rule: rule.name, message });
        }
      }
    }
    for (const rule of textRules) {
      source.split('\n').forEach((text, index) => {
        if (rule.pattern.test(text)) findings.push({ file: path, line: index + 1, rule: rule.name, message: rule.message });
      });
    }
  }
  return findings;
}

const startsIn = (target: string | undefined, folder: string) => target !== undefined && (target === folder || target.startsWith(`${folder}/`));

/** Packages a team's code may take from the platform. Everything else of the platform is its own business. */
const TEAM_MAY_USE = new Set(['@garage/subgraph-kit', '@garage/screen-schema', '@garage/cli', '@garage/design-tokens']);

/** The rules for a team repo: its graph and its service meet over HTTP only, and its modules meet in the graph. */
export function teamRules(root: string): { imports: ImportRule[] } {
  const modules = existsSync(join(root, 'modules')) ? readdirSync(join(root, 'modules')).filter((n) => statSync(join(root, 'modules', n)).isDirectory()) : [];
  const rules: ImportRule[] = [
    {
      name: 'graph-and-service-apart',
      in: 'graph/',
      check: (_spec, target) => (startsIn(target, 'service') ? 'The graph talks to the service over HTTP. It does not import its code.' : undefined),
    },
    {
      name: 'graph-and-service-apart',
      in: 'service/',
      check: (_spec, target) => (startsIn(target, 'graph') ? 'The service does not import the graph. Only the graph calls the service, over HTTP.' : undefined),
    },
    {
      name: 'stay-in-the-repo',
      in: '',
      check: (_spec, target) => (target !== undefined && (target === '..' || target.startsWith('../')) ? 'A relative import leaves this repository. Take shared code from a platform package (@garage/...), not from a folder next to it.' : undefined),
    },
    {
      name: 'platform-packages-a-team-may-use',
      in: '',
      check: (spec) => (spec.startsWith('@garage/') && !TEAM_MAY_USE.has(spec.split('/').slice(0, 2).join('/')) ? `${spec} is a part of the platform. A team uses @garage/subgraph-kit, @garage/screen-schema, @garage/design-tokens and @garage/cli.` : undefined),
    },
  ];
  for (const a of modules) {
    for (const b of modules) {
      if (a === b) continue;
      rules.push({
        name: 'modules-apart',
        in: `modules/${a}/`,
        check: (_spec, target) => (startsIn(target, `modules/${b}`) ? `The module "${a}" does not import the module "${b}". They meet in the graph.` : undefined),
      });
    }
  }
  return { imports: rules };
}
