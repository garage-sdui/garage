'use client';
import { createBusy, keepDraft, createStore, ensureKey, initialState, isVisible, resolveProps, runActions, sanitize, setField, bindPath, type AppActions, type ScreenAnswer, type State, type Store } from '@garage/renderer';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { EnvContext, type Env } from './env.js';
import { componentFor } from './registry.js';

export interface ScreenViewProps {
  screen: ScreenAnswer;
  /** What the app does for each action. The view wraps its calls so skeletons and blocking work. */
  app: AppActions;
  hrefFor(screen: string, params: Record<string, string>): string;
  locale?: string;
  timeZone?: string;
  /** Told about drawing problems, such as a component this app lacks. */
  onIssue?(message: string): void;
  /** True while the app itself is loading this screen again. */
  loading?: boolean;
  /** Where map pictures come from. OpenStreetMap's own are for light use. */
  mapTiles?: string;
}

/**
 * Draws a screen. The server has filled in its values; the store holds only what a person types, so
 * loading the screen again never wipes a form.
 */
export function ScreenView({ screen, app, hrefFor, locale = 'en-US', timeZone = 'UTC', onIssue, loading = false, mapTiles = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' }: ScreenViewProps) {
  const safe = useMemo(() => sanitize(screen.layout, (type) => componentFor(type) !== undefined), [screen.layout]);
  const [store] = useState<Store>(() => {
    const s = createStore(initialState(screen));
    ensureKey(s);
    return s;
  });
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);

  // A new answer for the same screen and version: new data, same form. Another version: start again.
  const shown = useRef(screen);
  useLayoutEffect(() => {
    if (shown.current === screen) return;
    const next = initialState(screen);
    const same = shown.current.id === screen.id && shown.current.version === screen.version;
    const now = store.get();
    store.replace(same && !now.__reset ? { ...next, form: now.form as State, errors: now.errors as State, __key: now.__key } : { ...next, __key: crypto.randomUUID() });
    shown.current = screen;
  }, [screen, store]);

  const latest = useRef(app);
  latest.current = app;
  const [waiting, setWaiting] = useState(false);
  const [running, setRunning] = useState(false);
  const busy = useMemo(() => createBusy(setWaiting, setRunning), []);
  const wrapped = useMemo<AppActions>(() => ({
    navigate: (s, p) => latest.current.navigate(s, p),
    setParams: (p) => busy.track(Promise.resolve(latest.current.setParams(p))),
    refresh: () => busy.track(Promise.resolve(latest.current.refresh())),
    submit: (n, i, k) => busy.track(latest.current.submit(n, i, k)),
    toast: (m, t) => latest.current.toast(m, t),
    lookup: async (n, i) => latest.current.lookup?.(n, i),
  }), [busy]);

  useEffect(() => { for (const issue of safe.issues) onIssue?.(issue); }, [safe, onIssue]);

  const env: Env = useMemo(() => ({
    locale, timeZone, waiting: waiting || loading, pending: running || loading, params: screen.params, hrefFor,
    navigate: (s, p) => void wrapped.navigate(s, p), setParams: (p) => void wrapped.setParams(p),
    lookup: (n, i) => wrapped.lookup!(n, i), mapTiles,
    // Straight to the app, so a draft being kept never greys out the buttons.
    keep: (n) => keepDraft(store, latest.current, n),
  }), [locale, timeZone, waiting, loading, running, screen.params, hrefFor, wrapped, mapTiles, store]);

  const render = (id: string): ReactNode => {
    const element = safe.elements[id];
    if (!element || !isVisible(element.visible, state)) return null;
    const Component = componentFor(element.type);
    if (!Component) return null;
    const props = resolveProps(element.props, state);
    const path = bindPath(element.props.value);
    const key = typeof props.name === 'string' ? props.name : undefined;
    const field = path ? { value: props.value, set: (v: unknown) => setField(store, path, key, v), error: key ? ((state.errors as Record<string, string> | undefined)?.[key]) : undefined } : undefined;
    return (
      <Component key={id} props={props} unavailable={element.unavailable ?? {}} self={{ id, elements: safe.elements, raw: element.props, store, state }} field={field}
        onPress={element.on?.press ? () => void runActions(element.on!.press, store, wrapped) : undefined}
        onLater={(name) => runActions({ action: 'submit', params: { name } }, store, wrapped)}
        onSubmit={element.on?.submit ? () => void runActions(element.on!.submit, store, wrapped) : undefined}>
        {(element.children ?? []).map(render)}
      </Component>
    );
  };

  if (safe.root === undefined) return <p role="status">There is nothing to show on this page.</p>;
  return (
    <EnvContext value={env}>
      <div aria-busy={waiting || loading}>
        <span className="sr-only" role="status">{waiting || loading ? 'Loading' : ''}</span>
        {render(safe.root)}
      </div>
    </EnvContext>
  );
}
