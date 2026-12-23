import { normType } from '@garage/contracts';
import type { Format } from './components.js';
import { formatValue } from './format.js';
import type { Layout, ScreenElement } from './screen.js';
import { isBindRef, isStateRef, isVisible, readState } from './state.js';

// A screen file says where each value comes from; an app is sent the value itself, already in words. This is
// where the one becomes the other, on the server, so an app has nothing to look up, format or decide. What a
// person types is the exception: it changes while the page is open, so it stays a binding the app follows.

export interface FinishInput {
  data: Record<string, unknown>;
  params: Record<string, string>;
  me: Record<string, unknown>;
  /** What could not be loaded, by path. The path "/" is a failure that did not say where it was. */
  problems: readonly { path: string; reason: string }[];
  locale: string;
  timeZone: string;
  /** The moment, for what day it is where the person is. */
  now?: Date;
}

/** An element as an app is sent it: props hold values, and what could not be loaded is named by prop. */
export type FinishedElement = ScreenElement & { unavailable?: Record<string, string> };
export type FinishedLayout = Omit<Layout, 'elements'> & { elements: Record<string, FinishedElement> };

type Props = Record<string, unknown>;
type Row = Record<string, unknown>;

const steps = (path: string) => path.split('/').filter(Boolean);
const startsWith = (path: readonly string[], start: readonly string[]) => start.every((step, i) => path[i] === step);
const isRow = (row: unknown): row is Row => typeof row === 'object' && row !== null && !Array.isArray(row);

/** Every place a value reads from, however deep. */
function refsIn(value: unknown): string[] {
  if (isStateRef(value)) return [value.$state];
  if (typeof value !== 'object' || value === null || isBindRef(value)) return [];
  return Object.values(value).flatMap(refsIn);
}

const real = (make: () => unknown) => {
  try {
    make();
    return true;
  } catch {
    return false;
  }
};

export function finishLayout(layout: Layout, input: FinishInput): { layout: FinishedLayout; essentialFailed: { id: string; reason: string }[] } {
  // An app says its own locale and time zone, so either may be something no one speaks.
  const locale = real(() => new Intl.NumberFormat(input.locale)) ? input.locale : 'en-US';
  const timeZone = real(() => new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone })) ? input.timeZone : 'UTC';
  const words = (value: unknown, format: Format) => (value === null || value === undefined || value === '' ? value : formatValue(value, format, locale, timeZone));

  const state: Row = {
    ...layout.state,
    ...input.data,
    params: input.params,
    me: input.me,
    now: { today: new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(input.now ?? new Date()) },
    problems: Object.fromEntries(input.problems.map((p) => [steps(p.path).join('_'), p.reason])),
  };
  // What the app changes while the page is open: the form, its problems, and anything else a field writes to.
  const typed = new Set(['form', 'errors']);
  const findBound = (value: unknown): void => {
    if (isBindRef(value)) typed.add(steps(value.$bindState)[0]!);
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(findBound);
  };
  findBound(layout.elements);
  const isTyped = (path: string) => typed.has(steps(path)[0]!);

  /** Each binding becomes its value. What was read is data, so it is not searched for bindings of its own. */
  const fill = (value: unknown): unknown => {
    if (isStateRef(value)) return isTyped(value.$state) ? value : readState(state, value.$state);
    if (isBindRef(value)) return value;
    if (Array.isArray(value)) return value.map(fill);
    if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v)]));
    return value;
  };

  /** A form's first value may say what to use when there is none: { $state, or }. Only here, where state starts. */
  const first = (value: unknown): unknown => {
    if (isStateRef(value) && 'or' in value) {
      const found = readState(state, value.$state);
      return found === undefined || found === null || found === '' ? first(value.or) : found;
    }
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && !isStateRef(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, first(v)]));
    return fill(value);
  };

  // ---- formats: a component that names one gets the words, and only the fields it shows ----
  const rowsWith = (rows: unknown, keep: readonly (string | undefined)[], formats: ReadonlyMap<string, Format>) =>
    (Array.isArray(rows) ? rows.filter(isRow).map((row) =>
      Object.fromEntries([...new Set(['id', ...keep])].flatMap((field) => (field !== undefined && Object.hasOwn(row, field) ? [[field, formats.has(field) ? words(row[field], formats.get(field)!) : row[field]]] : [])))) : rows);
  const withoutFormat = <T extends { format?: Format | undefined }>({ format: _drop, ...rest }: T) => (void _drop, rest);

  const formatted = (type: string, props: Props): Props => {
    const opens = (props.open as { idField?: string } | undefined)?.idField;
    switch (normType(type)) {
      case 'Stat': {
        const { format, ...rest } = props as Props & { format?: Format };
        return format === undefined || isStateRef(rest.value) ? props : { ...rest, value: words(rest.value, format) };
      }
      case 'DataTable': {
        const columns = props.columns as { field: string; label: string; format?: Format }[];
        // A field that is also needed as it is (to open the row, or in a second column) stays so, with its format.
        const own = (c: { field: string; format?: Format }) => c.format !== undefined && c.field !== opens && columns.filter((o) => o.field === c.field).length === 1;
        const formats = new Map(columns.filter(own).map((c) => [c.field, c.format!]));
        return { ...props, rows: rowsWith(props.rows, [...columns.map((c) => c.field), opens], formats), columns: columns.map((c) => (own(c) ? withoutFormat(c) : c)) };
      }
      case 'DataList': {
        const second = props.secondary as { field: string; format?: Format } | undefined;
        const raw = [props.primary as string, props.badge as string | undefined, opens];
        const own = second?.format !== undefined && !raw.includes(second.field);
        return { ...props, rows: rowsWith(props.rows, [...raw, second?.field], own ? new Map([[second.field, second.format!]]) : new Map()), ...(own && { secondary: withoutFormat(second) }) };
      }
      case 'Chart':
        return { ...props, rows: rowsWith(props.rows, [props.label as string, props.value as string], new Map()) };
      default:
        return props;
    }
  };

  // ---- failures: which value was lost to which problem ----
  /** The steps to the first empty value on the way to a path, or undefined when there is a value. */
  const emptyAt = (path: readonly string[]) => {
    for (let n = 1; n <= path.length; n += 1) {
      const start = path.slice(0, n);
      if ((readState(state, `/${start.join('/')}`) ?? undefined) === undefined) return start;
    }
    return undefined;
  };
  const isData = (path: string) => !isTyped(path) && !['params', 'me', 'problems', 'now'].includes(steps(path)[0]!);
  /** Why the value at a path is missing, if a failure is the reason: at it, above it, or beside it when both lost their parent. */
  const lostTo = (path: string) => {
    const empty = isData(path) ? emptyAt(steps(path)) : undefined;
    return empty && input.problems.find((p) => steps(p.path).length > 0 && (startsWith(steps(p.path), empty) || startsWith(empty, steps(p.path))))?.reason;
  };
  /** The same for an essential element, which also may not be incomplete, or empty after a failure nobody can place. */
  const failedFor = (path: string) =>
    lostTo(path) ?? (isData(path)
      ? input.problems.find((p) => (steps(p.path).length === 0 ? emptyAt(steps(path)) !== undefined : startsWith(steps(p.path), steps(path))))?.reason
      : undefined);

  // ---- the walk, from the root, so a part that is not shown takes what is in it along ----
  const elements: Record<string, FinishedElement> = {};
  const essentialFailed: { id: string; reason: string }[] = [];
  const seen = new Map<string, boolean>();
  const visit = (id: string): boolean => {
    if (seen.has(id)) return seen.get(id)!;
    const element = Object.hasOwn(layout.elements, id) ? layout.elements[id] : undefined;
    // An id that names nothing is left for the app to report.
    if (!element) return true;
    const { visible, ...rest } = element;
    const later = typeof visible === 'object' && isTyped(visible.$state);
    const shown = later || isVisible(visible, state);
    seen.set(id, shown);
    if (!shown) return false;

    const unavailable: Record<string, string> = {};
    for (const [name, value] of Object.entries(element.props)) {
      const reason = refsIn(value).map(lostTo).find((r) => r !== undefined);
      if (reason) unavailable[name] = reason;
    }
    if (element.essential) {
      const reason = refsIn(element.props).map(failedFor).find((r) => r !== undefined);
      if (reason) essentialFailed.push({ id, reason });
    }
    elements[id] = {
      ...rest,
      ...(later && { visible }),
      props: formatted(element.type, fill(element.props) as Props),
      ...(element.fallback && { fallback: { ...element.fallback, props: formatted(element.fallback.type, fill(element.fallback.props) as Props) } }),
      ...(element.on && { on: fill(element.on) as NonNullable<ScreenElement['on']> }),
      ...(Object.keys(unavailable).length > 0 && { unavailable }),
    };
    if (element.children) elements[id].children = element.children.filter(visit);
    return true;
  };
  // A page whose root is not shown is an empty page, not a broken one.
  if (!visit(layout.root)) elements[layout.root] = { type: 'Stack', props: {} };

  const kept = Object.entries(layout.state ?? {}).filter(([name]) => typed.has(name)).map(([name, value]) => [name, first(value)] as const);
  return { layout: { root: layout.root, elements, ...(kept.length > 0 && { state: Object.fromEntries(kept) }) }, essentialFailed };
}
