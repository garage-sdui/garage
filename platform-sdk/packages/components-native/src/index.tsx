import { createBusy, keepDraft, createStore, ensureKey, initialState, isVisible, resolveProps, runActions, sanitize, setField, bindPath, type AppActions, type ScreenAnswer, type State, type Store } from '@garage/renderer';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { EnvContext, type Env } from './env';
import { componentFor } from './registry';

export { registry, registerComponent, registeredIds, componentFor } from './registry';

export interface ScreenViewProps {
  screen: ScreenAnswer;
  app: AppActions;
  locale?: string;
  timeZone?: string;
  onIssue?(message: string): void;
  mapTiles?: string;
}

/** The phone's version of ScreenView: the same store, checks and actions, drawn with React Native. */
export function ScreenView({ screen, app, locale = 'en-US', timeZone = 'UTC', onIssue, mapTiles = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' }: ScreenViewProps) {
  const safe = useMemo(() => sanitize(screen.layout, (type) => componentFor(type) !== undefined), [screen.layout]);
  const [store] = useState<Store>(() => {
    const s = createStore(initialState(screen));
    ensureKey(s);
    return s;
  });
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);

  const shown = useRef(screen);
  useLayoutEffect(() => {
    if (shown.current === screen) return;
    const next = initialState(screen);
    const same = shown.current.id === screen.id && shown.current.version === screen.version;
    const now = store.get();
    store.replace(same && !now.__reset ? { ...next, form: now.form as State, errors: now.errors as State, __key: now.__key } : { ...next, __key: String(Math.random()).slice(2) + Date.now() });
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
    locale, timeZone, waiting, pending: running, params: screen.params,
    navigate: (s, p) => void wrapped.navigate(s, p), setParams: (p) => void wrapped.setParams(p),
    lookup: (n, i) => wrapped.lookup!(n, i), mapTiles, keep: (n) => keepDraft(store, latest.current, n),
  }), [locale, timeZone, waiting, running, screen.params, wrapped, mapTiles, store]);

  const render = (id: string): ReactNode => {
    const element = safe.elements[id];
    if (!element || !isVisible(element.visible, state)) return null;
    const Component = componentFor(element.type);
    if (!Component) return null;
    const props = resolveProps(element.props, state);
    const path = bindPath(element.props.value);
    const key = typeof props.name === 'string' ? props.name : undefined;
    const field = path ? { value: props.value, set: (v: unknown) => setField(store, path, key, v), error: key ? (state.errors as Record<string, string> | undefined)?.[key] : undefined } : undefined;
    return (
      <Component key={id} props={props} unavailable={element.unavailable ?? {}} self={{ id, elements: safe.elements, raw: element.props, store, state }} field={field}
        onPress={element.on?.press ? () => void runActions(element.on!.press, store, wrapped) : undefined}
        onLater={(name) => runActions({ action: 'submit', params: { name } }, store, wrapped)}
        onSubmit={element.on?.submit ? () => void runActions(element.on!.submit, store, wrapped) : undefined}>
        {(element.children ?? []).map(render)}
      </Component>
    );
  };
  if (safe.root === undefined) return null;
  return <EnvContext value={env}>{render(safe.root)}</EnvContext>;
}
