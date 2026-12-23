import { Kind, parse, validate, type DocumentNode, type GraphQLSchema, type SelectionSetNode } from 'graphql';
import { normType } from '@garage/contracts';
import { componentTable, propProblems } from './components.js';
import { compareVersions, SUPPORTED_RENDERERS } from './renderer.js';
import { MAX_ELEMENTS, MAX_FALLBACKS, MAX_LAYOUT_BYTES, RESERVED_STATE, ScreenFile, minRendererFor, moduleOf, type ModuleFile, type ScreenFile as ScreenFileT } from './screen.js';
import { isBindRef, statePaths } from './state.js';

export interface QueryShape {
  [field: string]: QueryShape | null;
}

const FORBIDDEN_ROOTS = new Set(['screen', 'runAction', 'navigation', 'me', 'lookup']);
export const MAX_QUERY_DEPTH = 8;
export const MAX_ROOT_FIELDS = 3;

function shapeOf(set: SelectionSetNode | undefined, doc: DocumentNode): QueryShape | null {
  if (!set) return null;
  const shape: QueryShape = {};
  for (const selection of set.selections) {
    if (selection.kind === Kind.FIELD) shape[selection.alias?.value ?? selection.name.value] = shapeOf(selection.selectionSet, doc);
    else if (selection.kind === Kind.INLINE_FRAGMENT) Object.assign(shape, shapeOf(selection.selectionSet, doc) ?? {});
    else {
      const fragment = doc.definitions.find((d) => d.kind === Kind.FRAGMENT_DEFINITION && d.name.value === selection.name.value);
      if (fragment && fragment.kind === Kind.FRAGMENT_DEFINITION) Object.assign(shape, shapeOf(fragment.selectionSet, doc) ?? {});
    }
  }
  return shape;
}

const depthOf = (shape: QueryShape | null): number => (shape ? 1 + Math.max(0, ...Object.values(shape).map(depthOf)) : 0);

/** The names a query returns, nested. Throws on a query that does not parse. */
export function queryShape(query: string): { shape: QueryShape; operation: 'query' | 'mutation' | 'subscription'; variables: string[]; doc: DocumentNode } {
  const doc = parse(query);
  const operation = doc.definitions.find((d) => d.kind === Kind.OPERATION_DEFINITION);
  if (!operation || operation.kind !== Kind.OPERATION_DEFINITION) throw new Error('no operation');
  return {
    shape: shapeOf(operation.selectionSet, doc) ?? {},
    operation: operation.operation,
    variables: (operation.variableDefinitions ?? []).map((v) => v.variable.name.value),
    doc,
  };
}

/** A path such as /order/lines/0/title is covered when each name is in the shape (row numbers are skipped). */
export function covered(path: string, shape: QueryShape): boolean {
  let node: QueryShape | null = shape;
  for (const step of path.split('/').slice(1)) {
    if (node === null) return true;
    if (/^\d+$/.test(step)) continue;
    if (!Object.hasOwn(node, step)) return false;
    node = node[step] ?? null;
  }
  return true;
}

export interface CheckContext {
  /** The module that owns the screen. */
  module?: ModuleFile;
  /** The live public graph: when given, the query and every mutation are validated against it. */
  graph?: GraphQLSchema;
  /** Flags that exist (every module's list); a flag outside it is refused. */
  knownFlags?: ReadonlySet<string>;
}

/** Every problem with a screen file, as "place: message" lines. Empty means it can be published. */
export function checkScreenFile(input: unknown, ctx: CheckContext = {}): string[] {
  const parsed = ScreenFile.safeParse(input);
  if (!parsed.success) return parsed.error.issues.map((issue) => `${issue.path.join('.') || 'file'}: ${issue.message}`);
  const file: ScreenFileT = parsed.data;
  const problems: string[] = [];
  const say = (where: string, message: string) => problems.push(`${where}: ${message}`);

  if (JSON.stringify(file.layout).length > MAX_LAYOUT_BYTES) say('layout', 'is larger than 256 KB');
  const { elements, root } = file.layout;
  if (Object.keys(elements).length > MAX_ELEMENTS) say('layout', `has more than ${MAX_ELEMENTS} elements`);
  if (!elements[root]) say('layout.root', `"${root}" is not an element`);

  const table = componentTable();
  const parents = new Map<string, string>();
  if (file.flag && ctx.knownFlags && !ctx.knownFlags.has(file.flag)) say('flag', `"${file.flag}" is not listed in any module.json`);
  if (file.flag && ctx.module && !ctx.module.flags.includes(file.flag)) say('flag', `"${file.flag}" is not listed in this module's module.json`);
  for (const [id, element] of Object.entries(elements)) {
    for (const problem of propProblems(element.type, element.props)) say(`layout.elements.${id}.props`, problem);
    if (element.children && !table[normType(element.type)]?.container) say(`layout.elements.${id}`, `${element.type} cannot have children`);
    for (const child of element.children ?? []) {
      if (!elements[child]) say(`layout.elements.${id}.children`, `"${child}" is not an element`);
      else if (parents.has(child)) say(`layout.elements.${id}.children`, `"${child}" is used twice`);
      else parents.set(child, id);
    }
    let depth = 0;
    for (let f = element.fallback; f; f = f.fallback) {
      depth += 1;
      for (const problem of propProblems(f.type, f.props)) say(`layout.elements.${id}.fallback`, problem);
      if (depth > MAX_FALLBACKS) say(`layout.elements.${id}.fallback`, `at most ${MAX_FALLBACKS} in a row`);
    }
    // Only the element's own values are checked, so on a box around other elements it would protect none of them.
    if (element.essential && (element.children?.length ?? 0) > 0) say(`layout.elements.${id}.essential`, 'mark the element that shows the value, not one that holds others');
    if (element.flag && ctx.knownFlags && !ctx.knownFlags.has(element.flag)) say(`layout.elements.${id}.flag`, `"${element.flag}" is not listed in any module.json`);
    if (element.flag && ctx.module && !ctx.module.flags.includes(element.flag)) say(`layout.elements.${id}.flag`, `"${element.flag}" is not listed in this module's module.json`);
  }
  const seen = new Set<string>();
  const walk = (id: string, depth: number) => {
    if (seen.has(id) || depth > 32) return;
    seen.add(id);
    for (const child of elements[id]?.children ?? []) walk(child, depth + 1);
  };
  walk(root, 0);
  for (const id of Object.keys(elements)) if (!seen.has(id)) say(`layout.elements.${id}`, 'is not reachable from the root');

  if (ctx.module) {
    if (moduleOf(file.id) !== ctx.module.id) say('id', `"${file.id}" is outside the namespace "${ctx.module.id}."`);
    if (!ctx.module.screens.includes(file.id)) say('id', `"${file.id}" is not listed in module.json`);
  }

  const min = minRendererFor(file.layout, table);
  if (SUPPORTED_RENDERERS.every((r) => compareVersions(r, min) < 0)) say('layout', `needs renderer ${min}, which no supported renderer has`);

  let shape: QueryShape = {};
  if (file.query) {
    try {
      const q = queryShape(file.query);
      shape = q.shape;
      if (q.operation !== 'query') say('query', 'must be a query');
      if (depthOf(q.shape) > MAX_QUERY_DEPTH) say('query', `is more than ${MAX_QUERY_DEPTH} levels deep`);
      if (Object.keys(q.shape).length > MAX_ROOT_FIELDS) say('query', `asks for more than ${MAX_ROOT_FIELDS} root fields`);
      for (const name of Object.keys(q.shape)) {
        if (FORBIDDEN_ROOTS.has(name) || (RESERVED_STATE as readonly string[]).includes(name)) say('query', `"${name}" is a name the platform keeps`);
      }
      for (const variable of q.variables) if (!file.params || !(variable in file.params)) say('query', `variable $${variable} has no entry in params`);
      for (const match of file.query.matchAll(/(?:first|last)\s*:\s*(\d+)/g)) if (Number(match[1]) > 50) say('query', 'a list asks for more than 50 rows');
      if (ctx.graph) for (const error of validate(ctx.graph, q.doc)) say('query', error.message);
    } catch (error) {
      say('query', error instanceof Error ? error.message : 'does not parse');
    }
  }
  for (const [name, action] of Object.entries(file.actions ?? {})) {
    try {
      const q = queryShape(action.mutation);
      if (q.operation !== 'mutation') say(`actions.${name}`, 'must be a mutation');
      if (ctx.graph) for (const error of validate(ctx.graph, q.doc)) say(`actions.${name}`, error.message);
    } catch (error) {
      say(`actions.${name}`, error instanceof Error ? error.message : 'does not parse');
    }
    if (action.check) {
      try {
        const c = queryShape(action.check.query);
        if (c.operation !== 'query') say(`actions.${name}.check`, 'must be a query');
        if (ctx.graph) for (const error of validate(ctx.graph, c.doc)) say(`actions.${name}.check`, error.message);
        for (const variable of Object.keys(action.check.variables)) {
          if (!c.variables.includes(variable)) say(`actions.${name}.check`, `the query has no variable ${variable}`);
        }
      } catch (error) {
        say(`actions.${name}.check`, error instanceof Error ? error.message : 'does not parse');
      }
    }
  }
  for (const [name, lookup] of Object.entries(file.lookups ?? {})) {
    try {
      const q = queryShape(lookup.query);
      if (q.operation !== 'query') say(`lookups.${name}`, 'must be a query');
      if (depthOf(q.shape) > MAX_QUERY_DEPTH) say(`lookups.${name}`, `is more than ${MAX_QUERY_DEPTH} levels deep`);
      for (const root of Object.keys(q.shape)) if (FORBIDDEN_ROOTS.has(root)) say(`lookups.${name}`, `"${root}" is a name the platform keeps`);
      if (ctx.graph) for (const error of validate(ctx.graph, q.doc)) say(`lookups.${name}`, error.message);
    } catch (error) {
      say(`lookups.${name}`, error instanceof Error ? error.message : 'does not parse');
    }
  }
  const fields = new Set(Object.values(elements).flatMap((e) => (typeof e.props.name === 'string' && isBindRef(e.props.value) ? [e.props.name] : [])));
  for (const [id, element] of Object.entries(elements)) {
    const type = normType(element.type);
    if (type === 'MapPicker') {
      const lookup = file.lookups?.[String(element.props.lookup)];
      if (!lookup) say(`layout.elements.${id}`, `lookup "${String(element.props.lookup)}" is not in lookups`);
      else try { if (typeof element.props.rows === 'string' && !covered(element.props.rows, queryShape(lookup.query).shape)) say(`layout.elements.${id}`, `${element.props.rows} is not returned by the lookup`); } catch { /* said above */ }
    }
    if (type === 'Steps') {
      for (const name of [element.props.draft, (element.props.later as { action?: string } | undefined)?.action]) if (name !== undefined && !file.actions?.[String(name)]) say(`layout.elements.${id}`, `action "${String(name)}" is not in actions`);
      for (const child of element.children ?? []) if (elements[child] && normType(elements[child].type) !== 'Step') say(`layout.elements.${id}.children`, `"${child}" is not a Step`);
    }
    if (type === 'Review') for (const f of (element.props.fields as { name: string }[] | undefined) ?? []) if (!fields.has(f.name)) say(`layout.elements.${id}`, `no field is named "${f.name}"`);
    for (const list of [element.on?.press, element.on?.submit]) {
      for (const action of list === undefined ? [] : Array.isArray(list) ? list : [list]) {
        if (action.action === 'submit' && !file.actions?.[action.params.name]) say(`layout.elements.${id}.on`, `action "${action.params.name}" is not in actions`);
      }
    }
  }

  const own = new Set(Object.keys(file.layout.state ?? {}));
  for (const path of statePaths([elements, file.layout.state])) {
    const head = path.split('/')[1]!;
    if ((RESERVED_STATE as readonly string[]).includes(head) || own.has(head)) continue;
    if (!covered(path, shape)) say('layout', `${path} is not returned by the query`);
  }
  return problems;
}

/** Every permission a screen names: to open it, to run its actions, and on its elements. */
export const permissionsOfScreen = (file: ScreenFileT) =>
  [file.permission, ...Object.values(file.actions ?? {}).map((a) => a.permission), ...Object.values(file.lookups ?? {}).map((l) => l.permission), ...Object.values(file.layout.elements).map((e) => e.requires)].filter(
    (p): p is string => !!p,
  );
