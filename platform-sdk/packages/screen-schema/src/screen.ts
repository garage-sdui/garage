import { z } from 'zod';
import { canonicalType, normType, shortType, type ComponentId } from '@garage/contracts';
import { ActionList, ScreenIdSchema, StoredAction, StoredLookup } from './actions.js';
import { componentTable, type ComponentTable } from './components.js';
import { compareVersions } from './renderer.js';
import { StatePath, Visible } from './state.js';

export const Permission = z.string().regex(/^[a-z][a-z0-9-]*:[a-z0-9-]+$/, 'must be a permission such as orders:read');
export const FlagName = z.string().regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)+$/, 'must be a flag name such as orders-express-checkout');
export const Variant = z.string().regex(/^[a-z][a-z0-9-]{0,30}$/);
export { ScreenIdSchema as ScreenId };

export interface Fallback {
  type: string;
  props: Record<string, unknown>;
  fallback?: Fallback | undefined;
}
export const FallbackElement: z.ZodType<Fallback> = z.lazy(() =>
  z.strictObject({ type: z.string(), props: z.record(z.string(), z.unknown()), fallback: FallbackElement.optional() }),
);

export const MAX_FALLBACKS = 3;
export const MAX_ELEMENTS = 500;
export const MAX_LAYOUT_BYTES = 256 * 1024;

export const ScreenElement = z.strictObject({
  type: z.string().min(1),
  props: z.record(z.string(), z.unknown()),
  children: z.array(z.string().min(1)).optional(),
  on: z.strictObject({ press: ActionList.optional(), submit: ActionList.optional() }).optional(),
  visible: Visible.optional(),
  fallback: FallbackElement.optional(),
  /** Only people with this permission get the element: the server removes it for everyone else. */
  requires: Permission.optional(),
  /** Only while this flag is on. */
  flag: FlagName.optional(),
  /** A stand-in is not good enough: an app that cannot draw this element itself does not get the screen. */
  essential: z.boolean().optional(),
});
export type ScreenElement = z.infer<typeof ScreenElement>;

/** A json-render style spec: root, elements, and starting state (such as a form's values). */
export const Layout = z.strictObject({
  root: z.string().min(1),
  elements: z.record(z.string(), ScreenElement),
  state: z.record(z.string(), z.unknown()).optional(),
});
export type Layout = z.infer<typeof Layout>;

export const ParamDef = z.strictObject({
  type: z.enum(['id', 'text', 'number', 'date', 'choice']),
  required: z.boolean().optional(),
  default: z.string().optional(),
  choices: z.array(z.string()).optional(),
  /** A value that works, shown as the hint in the studio's Params box, such as an id that exists. */
  example: z.string().max(60).optional(),
});

export const RESERVED_STATE = ['form', 'params', 'problems', 'errors', 'me', 'now'] as const;

/** A screen as a team writes it, in screens/*.json. */
export const ScreenFile = z.strictObject({
  id: ScreenIdSchema,
  variant: Variant.optional(),
  title: z.string().min(1).max(60),
  permission: Permission.optional(),
  /** The whole screen exists only while this flag is on: for everyone else it is not found, and it is not in the menu. */
  flag: FlagName.optional(),
  params: z.record(z.string().regex(/^[a-z][A-Za-z0-9]*$/), ParamDef).optional(),
  query: z.string().max(4000).optional(),
  actions: z.record(z.string().regex(/^[a-z][A-Za-z0-9]*$/), StoredAction).optional(),
  /** Questions its components ask while the page is open. The app sends a name and values, never a query. */
  lookups: z.record(z.string().regex(/^[a-z][A-Za-z0-9]*$/), StoredLookup).optional(),
  /** A page made in the studio carries its own menu entry. */
  nav: z.strictObject({ label: z.string().min(1).max(40), permission: Permission.optional() }).optional(),
  layout: Layout,
});
export type ScreenFile = z.infer<typeof ScreenFile>;

export const registryKey = (file: { id: string; variant?: string | undefined }) => (file.variant ? `${file.id}~${file.variant}` : file.id);

export const ModuleFile = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  owner: z.string().regex(/^[a-z][a-z0-9-]*$/),
  screens: z.array(ScreenIdSchema).min(1),
  nav: z.array(z.strictObject({ label: z.string().min(1).max(40), screen: ScreenIdSchema, permission: Permission.optional() })),
  subgraph: z.string().regex(/^[a-z][a-z0-9-]*$/),
  /** The repository the module's screen files are in, such as acme/vehicles: where Studio opens a pull request. */
  repo: z.string().regex(/^[\w][\w.-]*\/[\w][\w.-]*$/),
  /** The folder of screen files in that repository. */
  screensDir: z.string().regex(/^(?!.*\.\.)[\w][\w./-]*$/).default('screens'),
  flags: z.array(FlagName).default([]),
});
export type ModuleFile = z.infer<typeof ModuleFile>;

export const ProfileFile = z.strictObject({
  app: z.string().regex(/^[a-z][a-z0-9-]*$/),
  start: ScreenIdSchema,
  modules: z.array(z.strictObject({ id: z.string(), enabled: z.boolean(), tenants: z.array(z.string()).optional(), flag: FlagName.optional() })),
});
export type ProfileFile = z.infer<typeof ProfileFile>;

/** The screen's name is module.name: the module id is its namespace. */
export const moduleOf = (screenId: string) => screenId.split('.')[0]!;

// ---- versions, fallbacks, minRenderer --------------------------------------------------------

interface Drawable {
  type: string;
  props?: unknown;
  fallback?: Fallback | undefined;
  essential?: boolean | undefined;
}

function elementSince(element: Drawable, table: ComponentTable): string | undefined {
  const name = normType(element.type);
  const def = Object.hasOwn(table, name) ? table[name] : undefined;
  if (!def) return undefined;
  let min = def.since;
  if (element.props && typeof element.props === 'object' && def.propsSince) {
    for (const prop of Object.keys(element.props)) {
      const since = def.propsSince[prop];
      if (since && compareVersions(since, min) > 0) min = since;
    }
  }
  return min;
}

/** The fallback chain of an element: its own, else its component's default. */
const chainOf = (element: Drawable, table: ComponentTable): Fallback | undefined =>
  element.fallback ?? (table[normType(element.type)]?.fallback as Fallback | undefined);

/** The oldest renderer that draws the element or something along its fallback chain. */
export function chainSince(element: Drawable, table: ComponentTable, depth = 0): string | undefined {
  const own = elementSince(element, table);
  // An essential element has no stand-in: the renderer must draw the element itself.
  if (element.essential && depth === 0) return own;
  const next = depth < MAX_FALLBACKS ? chainOf(element, table) : undefined;
  const instead = next ? chainSince(next, table, depth + 1) : undefined;
  if (!own) return instead;
  if (!instead) return own;
  return compareVersions(instead, own) < 0 ? instead : own;
}

export function minRendererFor(layout: { elements: Record<string, Drawable> }, table: ComponentTable = componentTable()): string {
  let min = '1.0.0';
  for (const element of Object.values(layout.elements)) {
    const since = chainSince(element, table);
    if (since && compareVersions(since, min) > 0) min = since;
  }
  return min;
}

/** Whether an app has a component, by its full id. Built from the list the app sends (`hasFromList`). */
export type HasComponent = (id: ComponentId) => boolean;
const isThere = (type: string, has: HasComponent) => {
  try {
    return has(canonicalType(type));
  } catch {
    return false;
  }
};

/** What an app has, from the list of component ids it sent. */
export function hasFromList(list: readonly string[]): HasComponent {
  const ids = new Set(list.map((item) => { try { return canonicalType(item); } catch { return item; } }));
  return (id) => ids.has(id);
}

/**
 * The ids of the essential elements this app cannot draw itself (its renderer is too old, or it lacks the
 * component). Their fallbacks do not count. Run it on the layout a person may see, after pruning.
 */
export function missingEssential(layout: { elements: Record<string, Drawable> }, renderer: string, table: ComponentTable, has: HasComponent): string[] {
  return Object.entries(layout.elements)
    .filter(([, element]) => {
      if (!element.essential) return false;
      const own = elementSince(element, table);
      return !(own && compareVersions(renderer, own) >= 0 && isThere(element.type, has));
    })
    .map(([id]) => id);
}

function drawableFor(element: Drawable, renderer: string, table: ComponentTable, has: HasComponent, depth = 0): { type: string; props: unknown } | undefined {
  const own = elementSince(element, table);
  if (own && compareVersions(renderer, own) >= 0 && isThere(element.type, has)) return { type: element.type, props: element.props };
  if (depth >= MAX_FALLBACKS) return undefined;
  const next = chainOf(element, table);
  return next ? drawableFor(next, renderer, table, has, depth + 1) : undefined;
}

/**
 * A layout as one app should get it. Parts its renderer is too old for, and team components it wasn't built
 * with, become their fallbacks. A team component that stays keeps a fallback made only of core components, so
 * an app that lacks it after all (it said so wrongly) still draws something.
 */
export function specFor<L extends { elements: Record<string, ScreenElement> }>(layout: L, renderer: string, table: ComponentTable, has: HasComponent): L {
  const elements = Object.fromEntries(
    Object.entries(layout.elements).map(([id, element]) => {
      const { fallback: _drop, ...rest } = element;
      void _drop;
      const drawn = drawableFor(element, renderer, table, has);
      if (!drawn) return [id, rest];
      const onlyCore: HasComponent = (id) => !table[shortType(id)]?.team;
      const instead = table[normType(drawn.type)]?.team ? drawableFor(element, renderer, table, onlyCore) : undefined;
      return [id, { ...rest, type: drawn.type, props: drawn.props as Record<string, unknown>, ...(instead && { fallback: { type: instead.type, props: instead.props as Record<string, unknown> } }) }];
    }),
  );
  return { ...layout, elements };
}

/**
 * Removes the elements a person may not have, or whose flag is off, with everything under them.
 * Runs on the server, so nothing a person may not see reaches their app.
 */
export function pruneLayout<L extends { root: string; elements: Record<string, ScreenElement> }>(
  layout: L,
  allow: { permissions: readonly string[]; flags: ReadonlySet<string> },
): L {
  const removed = new Set<string>();
  const drop = (id: string) => {
    if (removed.has(id)) return;
    removed.add(id);
    for (const child of layout.elements[id]?.children ?? []) drop(child);
  };
  for (const [id, element] of Object.entries(layout.elements)) {
    if (element.requires && !allow.permissions.includes(element.requires)) drop(id);
    if (element.flag && !allow.flags.has(element.flag)) drop(id);
  }
  const elements = Object.fromEntries(
    Object.entries(layout.elements)
      .filter(([id]) => !removed.has(id))
      .map(([id, element]) => {
        const { requires: _r, flag: _f, ...rest } = element;
        void _r;
        void _f;
        return [id, rest.children ? { ...rest, children: rest.children.filter((child) => !removed.has(child)) } : rest];
      }),
  );
  return { ...layout, elements };
}

/** Every flag a layout names. */
export const flagsIn = (layout: { elements: Record<string, ScreenElement> }) => [...new Set(Object.values(layout.elements).flatMap((e) => (e.flag ? [e.flag] : [])))];

export { StatePath };
