import { z } from 'zod';
import { BindRef, StateRef, textOrState } from './state.js';
import { isComponentId, loadContracts, normType, shortType, type Contract } from '@garage/contracts';
import { compareVersions, RENDERER_VERSION } from './renderer.js';

export const TONES = ['default', 'muted', 'success', 'warning', 'danger', 'info'] as const;
export const SPACES = ['sm', 'md', 'lg'] as const;
export const FORMATS = ['text', 'number', 'money', 'distance', 'date', 'dateTime', 'yesNo'] as const;
export type Tone = (typeof TONES)[number];
export type Format = (typeof FORMATS)[number];

const Words = z.string().min(1).max(200);
const Maybe = textOrState(Words);
const Scalar = z.union([z.string().max(200), z.number(), z.boolean(), StateRef]);
const ScreenIdish = z.string().regex(/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/);
const Field = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,40}$/);
const Format = z.enum(FORMATS);

/** What a component needs to be known by the checker, the studio and both renderers. */
export interface ComponentDef {
  description: string;
  /** The first renderer version that draws it. */
  since: string;
  container?: boolean;
  props: z.ZodObject;
  /** A valid example, for the studio's Add button and the tests. */
  example: Record<string, unknown>;
  /** What an older app draws instead: a component with its own props. */
  fallback?: { type: string; props: Record<string, unknown> };
  /** Props added after the component, with the version that understands each. */
  propsSince?: Record<string, string>;
}

const def = (d: ComponentDef) => d;

const Option = z.strictObject({ value: z.string().max(80), label: Words });
const fieldProps = {
  name: Field.describe('Where problems for this field are shown, and its key in the form.'),
  label: Words,
  help: Words.optional(),
  /** A grey example shown in an empty box, such as "17 letters and numbers". It is a hint, not a value. */
  placeholder: Words.optional(),
  value: BindRef,
};

export const components = {
  Stack: def({ description: 'Lays its children out in a column, or a row that wraps.', since: '1.0.0', container: true, props: z.strictObject({ gap: z.enum(SPACES).optional(), direction: z.enum(['vertical', 'horizontal']).optional() }), example: { gap: 'md' } }),
  Grid: def({ description: 'Puts its children in columns that wrap on narrow screens.', since: '1.0.0', container: true, props: z.strictObject({ minWidth: z.enum(['narrow', 'wide']).optional() }), example: {} }),
  Card: def({ description: 'A bordered box around its children, with an optional title.', since: '1.0.0', container: true, props: z.strictObject({ title: Maybe.optional() }), example: { title: 'Card' } }),
  Details: def({ description: 'A section that opens and closes.', since: '1.1.0', container: true, props: z.strictObject({ summary: Words }), example: { summary: 'More' }, fallback: { type: 'Card', props: {} } }),
  Heading: def({ description: 'A page or section heading.', since: '1.0.0', props: z.strictObject({ text: Maybe, subtitle: Maybe.optional() }), example: { text: 'Heading' } }),
  Text: def({ description: 'A paragraph.', since: '1.0.0', props: z.strictObject({ text: Maybe, tone: z.enum(TONES).optional() }), example: { text: 'Some text' } }),
  Button: def({ description: 'A button. Its on.press says what it does.', since: '1.0.0', props: z.strictObject({ label: Words, emphasis: z.enum(['primary', 'secondary']).optional() }), example: { label: 'Press me' } }),
  Link: def({ description: 'A link to another screen.', since: '1.0.0', props: z.strictObject({ label: Maybe, screen: ScreenIdish, params: z.record(z.string(), Scalar).optional() }), example: { label: 'Open', screen: 'orders.list' } }),
  Alert: def({ description: 'A message about a problem or a change.', since: '1.0.0', props: z.strictObject({ tone: z.enum(['info', 'warning', 'danger', 'success']), title: Maybe, message: Maybe.optional() }), example: { tone: 'info', title: 'Note' } }),
  Badge: def({ description: 'A short status label.', since: '1.0.0', props: z.strictObject({ text: Maybe, tone: z.enum(TONES).optional() }), example: { text: 'Active', tone: 'success' } }),
  Stat: def({ description: 'One value with its label. The format says how to show a raw value.', since: '1.0.0', props: z.strictObject({ label: Words, value: z.union([z.string(), z.number(), z.boolean(), z.null(), StateRef]), format: Format.optional(), detail: Maybe.optional() }), example: { label: 'Label', value: '42' } }),
  Divider: def({ description: 'A thin line between parts.', since: '1.0.0', props: z.strictObject({}), example: {} }),
  EmptyState: def({ description: 'What to show when there is nothing yet.', since: '1.0.0', props: z.strictObject({ title: Words, message: Maybe.optional() }), example: { title: 'Nothing here yet' } }),
  DataList: def({
    description: 'A list of rows. Each row shows a main field and maybe a second. A row can open another screen.',
    since: '1.0.0',
    props: z.strictObject({
      title: Words.optional(), rows: StateRef, primary: Field,
      secondary: z.strictObject({ field: Field, format: Format.optional() }).optional(),
      badge: Field.optional(), empty: Words.optional(),
      open: z.strictObject({ screen: ScreenIdish, idField: Field, param: Field }).optional(),
    }),
    example: { title: 'Items', rows: { $state: '/items' }, primary: 'name' },
  }),
  DataTable: def({
    description: 'A table of rows with chosen columns. On a narrow screen it draws as a list.',
    since: '1.1.0',
    props: z.strictObject({
      title: Words.optional(), rows: StateRef, columns: z.array(z.strictObject({ field: Field, label: Words, format: Format.optional() })).min(1).max(8),
      empty: Words.optional(), open: z.strictObject({ screen: ScreenIdish, idField: Field, param: Field }).optional(),
    }),
    example: { rows: { $state: '/items' }, columns: [{ field: 'name', label: 'Name' }] },
    fallback: { type: 'Text', props: { text: 'Update the app to see this table.', tone: 'muted' } },
  }),
  Pager: def({ description: 'Next page of a list: opens this screen again with the next cursor.', since: '1.0.0', props: z.strictObject({ next: StateRef, param: Field.optional() }), example: { next: { $state: '/page/next' } } }),
  Chart: def({ description: 'Horizontal bars, one per row.', since: '1.1.0', props: z.strictObject({ title: Words.optional(), rows: StateRef, label: Field, value: Field }), example: { rows: { $state: '/items' }, label: 'name', value: 'count' }, fallback: { type: 'Text', props: { text: 'Update the app to see this chart.', tone: 'muted' } } }),
  Form: def({ description: 'Groups fields. Its on.submit runs one of the screen\'s actions with the form\'s values.', since: '1.0.0', container: true, props: z.strictObject({ submitLabel: Words.optional() }), example: { submitLabel: 'Save' } }),
  TextField: def({ description: 'A text box. Bind its value with $bindState.', since: '1.0.0', props: z.strictObject({ ...fieldProps, placeholder: Words.optional(), maxLength: z.int().min(1).max(500).optional() }), example: { name: 'name', label: 'Name', value: { $bindState: '/form/name' } } }),
  TextArea: def({ description: 'A multi-line text box.', since: '1.0.0', props: z.strictObject({ ...fieldProps, maxLength: z.int().min(1).max(2000).optional() }), example: { name: 'notes', label: 'Notes', value: { $bindState: '/form/notes' } } }),
  NumberField: def({ description: 'A number box.', since: '1.0.0', props: z.strictObject({ ...fieldProps, min: z.number().optional(), max: z.number().optional() }), example: { name: 'count', label: 'Count', value: { $bindState: '/form/count' } } }),
  DateField: def({ description: 'A date picker.', since: '1.0.0', props: z.strictObject({ ...fieldProps }), example: { name: 'day', label: 'Date', value: { $bindState: '/form/day' } } }),
  Checkbox: def({ description: 'A yes or no box.', since: '1.0.0', props: z.strictObject({ ...fieldProps }), example: { name: 'ok', label: 'Okay', value: { $bindState: '/form/ok' } } }),
  Select: def({ description: 'Pick one of several options.', since: '1.0.0', props: z.strictObject({ ...fieldProps, options: z.union([z.array(Option).min(1).max(30), StateRef]) }), example: { name: 'kind', label: 'Kind', value: { $bindState: '/form/kind' }, options: [{ value: 'a', label: 'A' }] } }),
} satisfies Record<string, ComponentDef>;

export type CoreType = keyof typeof components;
export const CORE_TYPES = Object.keys(components) as CoreType[];

/** A component a team owns, as its contract describes it: the apps that were built with it draw it. */
export interface TeamComponent {
  type: string;
  description: string;
  since: string;
  /** JSON Schema of its props, checked in a simple way: no unknown keys, required keys present. */
  propsSchema: { properties?: Record<string, unknown>; required?: string[] };
  fallback: { type: string; props: Record<string, unknown> };
  container?: boolean;
}

/** A contract a team owns, in the shape the checker and the version logic use. */
export const contractToTeam = (c: Contract): TeamComponent => ({
  type: shortType(c.id),
  description: c.description,
  since: c.since ?? '1.0.0',
  propsSchema: c.props,
  fallback: c.fallback ?? { type: 'Text', props: {} },
  ...(c.container && { container: true }),
});

let domain: readonly TeamComponent[] | undefined;
/** The components teams own, from the contracts this package was built with. */
export const domainComponents = (): readonly TeamComponent[] =>
  (domain ??= loadContracts().filter((c) => isComponentId(c.id) && !c.id.startsWith('core.') && c.fallback).map(contractToTeam));

/** What the version logic knows of a component. `team` marks one a team owns, which an app has only if it was built with it. */
export type ComponentTable = Record<string, Pick<ComponentDef, 'since' | 'fallback' | 'propsSince' | 'container'> & { team?: true }>;

/** The core components plus the teams' own, in the shape the version logic needs. */
export function componentTable(): ComponentTable {
  const table: ComponentTable = Object.fromEntries(Object.entries(components).map(([type, d]) => [type, { since: d.since, ...(d.fallback && { fallback: d.fallback }), ...(d.propsSince && { propsSince: d.propsSince }), ...(d.container && { container: d.container }) }]));
  for (const team of domainComponents()) table[team.type] = { since: team.since, fallback: team.fallback, team: true, ...(team.container && { container: true }) };
  return table;
}

/** Checks one element's props against its component. Returns messages; empty means fine. */
export function propProblems(type: string, props: unknown): string[] {
  const name = normType(type);
  if (Object.hasOwn(components, name)) {
    const result = components[name as CoreType].props.safeParse(props);
    return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.') || 'props'}: ${issue.message}`);
  }
  const team = domainComponents().find((item) => item.type === name);
  if (!team) return [`unknown component "${type}"`];
  if (typeof props !== 'object' || props === null) return ['props must be an object'];
  const known = Object.keys(team.propsSchema.properties ?? {});
  return [
    ...Object.keys(props).filter((key) => !known.includes(key)).map((key) => `${key}: unknown prop`),
    ...(team.propsSchema.required ?? []).filter((key) => !(key in props)).map((key) => `${key}: required`),
  ];
}

