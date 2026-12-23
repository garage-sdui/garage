import { z } from 'zod';
import { BindRef, StatePath, StateRef, textOrState } from './state.js';
import { isComponentId, loadContracts, normType, shortType, type Contract } from '@garage/contracts';
import { compareVersions, RENDERER_VERSION } from './renderer.js';

export const TONES = ['default', 'muted', 'success', 'warning', 'danger', 'info'] as const;
export const SPACES = ['sm', 'md', 'lg'] as const;
export const FORMATS = ['text', 'number', 'money', 'distance', 'date', 'dateTime', 'yesNo'] as const;
/** Every sum a screen can ask for. */
export const OPS = ['add', 'subtract', 'multiply', 'divide'] as const;
export type Op = (typeof OPS)[number];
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
  /**
   * What to say when the box is empty, or holds something its other props do not allow. Steps ask before going on.
   * An app older than 1.2.0 ignores it, which is safe: the service behind the form checks everything again.
   */
  required: Words.optional(),
};
/** One line made from a row: the words, with {value} for what the row holds at the path. */
const RowWords = z.strictObject({ path: StatePath, words: Words, format: Format.optional() });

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
  NumberField: def({ description: 'A number box.', since: '1.0.0', props: z.strictObject({ ...fieldProps, min: z.number().optional(), max: z.number().optional(), whole: z.boolean().optional() }), example: { name: 'count', label: 'Count', value: { $bindState: '/form/count' } } }),
  DateField: def({ description: 'A date picker.', since: '1.0.0', props: z.strictObject({ ...fieldProps, max: z.union([z.iso.date(), StateRef]).optional() }), example: { name: 'day', label: 'Date', value: { $bindState: '/form/day' } } }),
  Checkbox: def({ description: 'A yes or no box.', since: '1.0.0', props: z.strictObject({ ...fieldProps }), example: { name: 'ok', label: 'Okay', value: { $bindState: '/form/ok' } } }),
  Select: def({ description: 'Pick one of several options.', since: '1.0.0', props: z.strictObject({ ...fieldProps, options: z.union([z.array(Option).min(1).max(30), StateRef]), look: z.enum(['menu', 'cards']).optional(), detail: RowWords.optional(), skip: z.strictObject({ path: StatePath, equals: z.string().max(80) }).optional() }), example: { name: 'kind', label: 'Kind', value: { $bindState: '/form/kind' }, options: [{ value: 'a', label: 'A' }] } }),
  Steps: def({
    description: 'A form in steps, one on screen at a time. Each child is a Step. It checks a step before going on, and its on.submit runs after the last one.',
    since: '1.2.0', container: true,
    props: z.strictObject({ value: BindRef.optional().describe('Where the number of the step is kept, so a draft opens on it.'), draft: Field.optional().describe('An action that keeps what was entered so far, run quietly at each step.'), later: z.strictObject({ label: Words, action: Field }).optional().describe('A way to stop here: runs an action with what was entered so far.'), submitLabel: Words.optional() }),
    example: { submitLabel: 'Save' }, fallback: { type: 'Form', props: {} },
  }),
  Step: def({ description: 'One step of Steps: a question as its title, and a short name for the list of steps.', since: '1.2.0', container: true, props: z.strictObject({ title: Words, name: Words }), example: { title: 'Which vehicle?', name: 'Vehicle' }, fallback: { type: 'Card', props: {} } }),
  Review: def({
    description: 'What was entered in the fields it names, in words, each with a way back to change it.', since: '1.2.0',
    props: z.strictObject({ fields: z.array(z.strictObject({ name: Field, format: Format.optional() })).min(1).max(20) }),
    example: { fields: [{ name: 'name' }] }, fallback: { type: 'Text', props: { text: 'Check what you entered before you save.', tone: 'muted' } },
  }),
  Calculated: def({
    description: 'A sum that follows what is typed. The kinds of sum are fixed: a screen cannot hold a formula.', since: '1.2.0',
    props: z.strictObject({ label: Words, op: z.enum(OPS), values: z.array(z.union([z.number(), StateRef])).min(2).max(8), format: Format.optional(), empty: Words.optional() }),
    example: { label: 'Total', op: 'multiply', values: [{ $state: '/form/count' }, { $state: '/form/price' }], format: 'money' }, fallback: { type: 'Stack', props: {} },
  }),
  PickedText: def({
    description: 'A line about the row a person picked: the first of its texts the row has a value for.', since: '1.2.0',
    props: z.strictObject({ rows: StateRef, picked: StateRef, say: z.array(RowWords).min(1).max(6) }),
    example: { rows: { $state: '/items' }, picked: { $state: '/form/item' }, say: [{ path: '/count', words: '{value} left.' }] }, fallback: { type: 'Stack', props: {} },
  }),
  MapPicker: def({
    description: 'A map and a list of the same places. It asks one of the screen\'s lookups with lat and lng, and writes the place a person picks into the form. A row has id, label, lat and lng, and may have detail and miles.', since: '1.2.0',
    props: z.strictObject({
      label: Words, value: BindRef, lookup: Field, rows: StatePath.describe('Where the rows are in the answer of the lookup.'),
      start: z.strictObject({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
      fill: z.strictObject({ label: BindRef.optional(), lat: BindRef.optional(), lng: BindRef.optional() }).optional(),
      notice: z.strictObject({ path: StatePath, words: Words }).optional().describe('Said when the answer is true at the path.'),
      empty: Words.optional(),
    }),
    example: { label: 'Places', value: { $bindState: '/form/placeId' }, lookup: 'near', rows: '/near', start: { lat: 30.27, lng: -97.74 } },
    fallback: { type: 'Text', props: { text: 'Update the app to pick from a map.', tone: 'muted' } },
  }),
} satisfies Record<string, ComponentDef>;

/** A component's name in its short form, whatever way a screen spelled it. */
export const normTypeOf = normType;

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

