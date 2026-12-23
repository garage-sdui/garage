import { formatValue, isBindRef, normTypeOf, readState, resolveValue, writeState, type ActionList, type FinishedElement, type FinishedLayout, type Format, type Op } from '@garage/screen-schema';

// No React in this package: the website and the phone each have their own copy of React, and a hook
// shared between them would load the wrong one. Everything both need is plain code.

export type State = Record<string, unknown>;

/** What the server sends for a screen. */
export interface ScreenAnswer {
  id: string;
  version: number;
  variant?: string | null;
  title?: string | null;
  params: Record<string, string>;
  /** Values are filled in and in words already. Only what a person types is still a binding. */
  layout: FinishedLayout;
  maxAgeSec?: number;
}

/** The person who is signed in. */
export interface Me {
  sub: string;
  name: string;
  tenant: string;
  role: string;
  permissions: string[];
}

/** The state a screen starts from: a form's first values. The server has filled in everything else. */
export function initialState(screen: Pick<ScreenAnswer, 'layout'>): State {
  return { ...(structuredClone(screen.layout.state ?? {}) as State), errors: {} };
}

/** A tiny store. Each platform reads it with its own React. */
export interface Store {
  get(): State;
  set(path: string, value: unknown): void;
  replace(next: State): void;
  subscribe(listener: () => void): () => void;
  /** Drafts on their way. A send waits for them, so an older draft never lands after it. */
  drafting?: Promise<unknown>;
}
export function createStore(initial: State): Store {
  let state = initial;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    get: () => state,
    set(path, value) {
      state = writeState(state, path, value);
      emit();
    },
    replace(next) {
      state = next;
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const resolveProps = (props: Record<string, unknown>, state: State) => resolveValue(props, state) as Record<string, unknown>;
export const bindPath = (value: unknown): string | undefined => (isBindRef(value) ? value.$bindState : undefined);

/** Writes what was typed. A field being corrected stops being a problem. */
export function setField(store: Store, path: string, name: string | undefined, value: unknown) {
  store.set(path, value);
  const errors = store.get().errors as Record<string, string> | undefined;
  if (name && errors && name in errors) store.set('/errors', Object.fromEntries(Object.entries(errors).filter(([key]) => key !== name)));
}

export interface Safe {
  root: string | undefined;
  elements: Record<string, FinishedElement>;
  issues: string[];
}

/**
 * Before drawing: keep an element only if this app has its component; swap in the first fallback it
 * has; stop loops; drop what cannot be drawn. The server did this already for the app's version, so
 * this is only a second line of defence.
 */
export function sanitize(layout: FinishedLayout, supports: (type: string) => boolean): Safe {
  const kept = new Map<string, FinishedElement>();
  const issues: string[] = [];
  const visited = new Set<string>();
  const visit = (id: string, depth: number): string | undefined => {
    const element = Object.hasOwn(layout.elements, id) ? layout.elements[id] : undefined;
    if (!element || visited.has(id) || depth > 32) {
      issues.push(`${id}: dropped`);
      return undefined;
    }
    visited.add(id);
    let chosen: { type: string; props: Record<string, unknown> } = element;
    if (!supports(chosen.type)) {
      let f = element.fallback;
      let n = 0;
      while (f && n < 3 && !supports(f.type)) {
        f = f.fallback;
        n += 1;
      }
      if (!f || n >= 3) {
        issues.push(`${id}: ${element.type} is not supported here`);
        return undefined;
      }
      chosen = f;
    }
    const children = (element.children ?? []).map((c) => visit(c, depth + 1)).filter((c): c is string => c !== undefined);
    const { fallback: _f, ...rest } = element;
    void _f;
    kept.set(id, { ...rest, type: chosen.type, props: chosen.props, ...(element.children && { children }) });
    return id;
  };
  const root = visit(layout.root, 0);
  return { root, elements: Object.fromEntries(kept), issues };
}

// ---- actions ----------------------------------------------------------------------------------

export interface AppActions {
  navigate(screen: string, params: Record<string, string>): void | Promise<void>;
  setParams(params: Record<string, string>): void | Promise<void>;
  submit(name: string, input: State, key: string): Promise<SubmitResult | undefined>;
  refresh(): void | Promise<void>;
  /** Asks one of the screen's lookups. Undefined when there was no answer. */
  lookup?(name: string, input: State): Promise<State | undefined>;
  toast(message: string, tone?: 'info' | 'success' | 'warning' | 'danger'): void;
}

export interface SubmitResult {
  ok: boolean;
  message?: string | null;
  fieldProblems: { field: string; message: string }[];
  navigate?: { screen: string; params?: Record<string, string> | null } | null;
  refresh: boolean;
}

const asStrings = (record: Record<string, unknown> | undefined, state: State): Record<string, string> =>
  Object.fromEntries(Object.entries(record ?? {}).flatMap(([k, v]) => {
    const r = resolveValue(v, state);
    return r === undefined || r === null || r === '' ? [] : [[k, String(r)]];
  }));

/** Runs the actions of an event, in order. A submit sends the form's values once per press. */
export async function runActions(list: ActionList | undefined, store: Store, app: AppActions): Promise<void> {
  if (!list) return;
  for (const action of Array.isArray(list) ? list : [list]) {
    const state = store.get();
    switch (action.action) {
      case 'navigate':
        await app.navigate(action.params.screen, asStrings(action.params.params, state));
        break;
      case 'setParams':
        await app.setParams(asStrings(action.params.params, state));
        break;
      case 'refresh':
        await app.refresh();
        break;
      case 'reset':
        // The view starts the form again when the next answer of this screen arrives.
        store.set('/__reset', true);
        break;
      case 'toast':
        app.toast(action.params.message, action.params.tone);
        break;
      case 'submit': {
        await store.drafting;
        const key = (state.__key as string | undefined) ?? globalThis.crypto.randomUUID();
        const result = await app.submit(action.params.name, structuredClone((state.form as State | undefined) ?? {}), key);
        if (!result) {
          app.toast('That did not work. Try again.', 'danger');
          return;
        }
        store.set('/errors', Object.fromEntries(result.fieldProblems.map((p) => [p.field, p.message])));
        if (!result.ok) {
          if (result.message) app.toast(result.message, 'danger');
          return;
        }
        // The same form can be submitted again with a new key after it worked.
        store.set('/__key', globalThis.crypto.randomUUID());
        if (result.message) app.toast(result.message, 'success');
        if (result.navigate) await app.navigate(result.navigate.screen, (result.navigate.params as Record<string, string> | null) ?? {});
        else if (result.refresh) await app.refresh();
        break;
      }
    }
  }
}

/** Keeps what was entered so far, quietly: no message, and a key of its own. One at a time, in order. */
export function keepDraft(store: Store, app: AppActions, name: string): Promise<boolean> {
  const form = structuredClone((store.get().form as State | undefined) ?? {});
  const job = Promise.resolve(store.drafting).then(() => app.submit(name, form, globalThis.crypto.randomUUID())).then((r) => Boolean(r?.ok), () => false);
  store.drafting = job;
  return job;
}

/** The key of a form that has not been submitted yet: it stays the same across double presses. */
export function ensureKey(store: Store) {
  if (store.get().__key === undefined) store.set('/__key', globalThis.crypto.randomUUID());
}

// ---- steps ------------------------------------------------------------------------------------

type Elements = Record<string, FinishedElement>;
export interface StepField { name: string; type: string; props: Record<string, unknown>; path: string }
export interface StepInfo { id: string; name: string; title: string; fields: StepField[] }

/** The options of a Select: fixed ones, or rows, without those it says to skip. */
export function optionsOf(props: Record<string, unknown>): (State & { value: string; label: string })[] {
  const rows = (Array.isArray(props.options) ? props.options : []).filter((o): o is State & { value: string; label: string } => typeof o === 'object' && o !== null && 'value' in o);
  const skip = props.skip as { path: string; equals: string } | undefined;
  return skip ? rows.filter((o) => String(readState(o, skip.path)) !== skip.equals) : rows;
}

/** Each step with the fields inside it, however deep. */
export function stepsOf(elements: Elements, id: string): StepInfo[] {
  const fieldsIn = (ids: readonly string[]): StepField[] => ids.flatMap((child) => {
    const e = elements[child];
    if (!e) return [];
    const path = bindPath(e.props.value);
    return [...(path && typeof e.props.name === 'string' ? [{ name: e.props.name, type: normTypeOf(e.type), props: e.props, path }] : []), ...fieldsIn(e.children ?? [])];
  });
  return (elements[id]?.children ?? []).flatMap((child) => (elements[child] ? [{ id: child, name: String(elements[child].props.name), title: String(elements[child].props.title), fields: fieldsIn(elements[child].children ?? []) }] : []));
}

const numberOf = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN);

/** What is wrong in these fields, in the words of the page file. Only a field that says what to say is checked. */
export function problemsIn(fields: readonly StepField[], state: State): Record<string, string> {
  const wrong = (f: StepField): boolean => {
    const v = readState(state, f.path);
    if (v === undefined || v === null || v === false || String(v).trim() === '') return true;
    if (f.type === 'NumberField') {
      const n = numberOf(v);
      return !Number.isFinite(n) || (f.props.whole === true && !Number.isInteger(n)) || n < Number(f.props.min ?? -Infinity) || n > Number(f.props.max ?? Infinity);
    }
    if (f.type === 'Select') return !optionsOf(f.props).some((o) => o.value === v);
    return f.type === 'DateField' && typeof f.props.max === 'string' && String(v) > f.props.max;
  };
  return Object.fromEntries(fields.flatMap((f) => (typeof f.props.required === 'string' && wrong(f) ? [[f.name, f.props.required]] : [])));
}

/** The first step with one of these problems in it. */
export function firstBadStep(steps: readonly StepInfo[], errors: Record<string, unknown>): number | undefined {
  const at = steps.findIndex((s) => s.fields.some((f) => f.name in errors));
  return at < 0 ? undefined : at;
}

export function reviewRows(elements: Elements, fields: readonly { name: string; format?: Format }[], state: State, steps: readonly StepInfo[], locale: string, timeZone: string) {
  return fields.flatMap(({ name, format }) => {
    const e = Object.values(elements).find((x) => x.props.name === name && bindPath(x.props.value));
    if (!e) return [];
    const type = normTypeOf(e.type);
    const raw = readState(state, bindPath(e.props.value)!);
    const n = type === 'NumberField' ? numberOf(raw) : NaN;
    // A day has no time zone: read as noon where nobody's day differs.
    const value = type === 'Select' ? optionsOf(e.props).find((o) => o.value === raw)?.label
      : type === 'Checkbox' ? formatValue(Boolean(raw), 'yesNo')
      : type === 'DateField' && raw ? formatValue(`${String(raw)}T12:00:00Z`, 'date', locale, 'UTC')
      : formatValue(Number.isFinite(n) ? n : raw, format, locale, timeZone);
    const step = steps.findIndex((s) => s.fields.some((f) => f.name === name));
    return [{ name, label: String(e.props.label), value: value || '—', step: step < 0 ? undefined : step }];
  });
}

// ---- sums, and words from a row -----------------------------------------------------------------

/** One of the fixed sums, to two decimals. Nothing until every part is a number. */
export function calculate(op: Op, values: readonly unknown[]): number | undefined {
  const n = values.map(numberOf);
  if (n.length === 0 || n.some((x) => !Number.isFinite(x))) return undefined;
  const all = n.reduce((a, b) => (op === 'add' ? a + b : op === 'subtract' ? a - b : op === 'multiply' ? a * b : a / b));
  return Number.isFinite(all) ? Math.round((all + Number.EPSILON) * 100) / 100 : undefined;
}

export interface RowWords { path: string; words: string; format?: Format | undefined }
/** The first text the row has a value for. */
export function wordsFor(row: unknown, say: readonly RowWords[], locale: string, timeZone: string): string | undefined {
  for (const s of say) {
    const value = readState(row, s.path);
    if (value !== undefined && value !== null && value !== '') return s.words.replace('{value}', () => formatValue(value, s.format, locale, timeZone));
  }
  return undefined;
}
export const pickedWords = (rows: unknown, picked: unknown, say: readonly RowWords[], locale: string, timeZone: string) =>
  wordsFor(Array.isArray(rows) ? rows.find((r: State) => (r?.value ?? r?.id) === picked) : undefined, say, locale, timeZone);

// ---- busy: when skeletons show ------------------------------------------------------------

export const SKELETON_DELAY_MS = 150;
export const SKELETON_MINIMUM_MS = 300;

/**
 * Says when to cover data with skeletons while a call runs: not for a quick reply, and once shown, for
 * long enough to see. `running` is told at once, so buttons stop taking presses.
 */
export function createBusy(show: (busy: boolean) => void, running?: (running: boolean) => void) {
  let count = 0;
  let shownAt: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = (ms: number, run: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };
  const hide = () => {
    shownAt = undefined;
    show(false);
  };
  return {
    async track<T>(call: Promise<T>): Promise<T> {
      count += 1;
      if (count === 1) {
        running?.(true);
        if (shownAt === undefined) later(SKELETON_DELAY_MS, () => { shownAt = Date.now(); show(true); });
      }
      try {
        return await call;
      } finally {
        count -= 1;
        if (count === 0) {
          running?.(false);
          if (shownAt === undefined) clearTimeout(timer);
          else {
            const left = SKELETON_MINIMUM_MS - (Date.now() - shownAt);
            if (left <= 0) hide();
            else later(left, hide);
          }
        }
      }
    },
  };
}

export { formatValue, isBindRef, isStateRef, isVisible, resolveValue } from '@garage/screen-schema';
