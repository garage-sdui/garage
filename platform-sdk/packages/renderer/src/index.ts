import { isBindRef, resolveValue, writeState, type ActionList, type FinishedElement, type FinishedLayout } from '@garage/screen-schema';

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
      case 'toast':
        app.toast(action.params.message, action.params.tone);
        break;
      case 'submit': {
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

/** The key of a form that has not been submitted yet: it stays the same across double presses. */
export function ensureKey(store: Store) {
  if (store.get().__key === undefined) store.set('/__key', globalThis.crypto.randomUUID());
}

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
