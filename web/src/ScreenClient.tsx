'use client';
import { ScreenView, registeredIds } from '@garage/components-web';
import 'leaflet/dist/leaflet.css';
import { registerDomains } from './domains';
import type { AppActions, ScreenAnswer, SubmitResult } from '@garage/renderer';
import { RENDERER_VERSION, sendPersisted } from '@garage/screen-schema';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

type Answer = ScreenAnswer & { info?: Record<string, unknown> };
const APP = 'garage-web';
// Every team component this app contains is added before any screen is drawn.
registerDomains();

const SCREEN = 'query Screen($id: ID!, $params: JSON, $ctx: ClientContext!) { screen(id: $id, params: $params, ctx: $ctx) { id version variant title params layout maxAgeSec info } }';
const ACTION = 'mutation Run($input: RunActionInput!, $ctx: ClientContext!) { runAction(input: $input, ctx: $ctx) { ok message fieldProblems { field message } navigate { screen params } refresh } }';
const LOOKUP = 'query Lookup($input: LookupInput!, $ctx: ClientContext!) { lookup(input: $input, ctx: $ctx) { data } }';

const REPORT = 'mutation Report($input: ClientErrorInput!, $ctx: ClientContext!) { reportClientError(input: $input, ctx: $ctx) }';
const SCREEN_ID = /^[a-z][a-z0-9-]*\.[a-z0-9-]+$/;
const hrefFor = (screen: string, params: Record<string, string>) => {
  // A screen id comes from data in some screens: anything that is not a plain screen id goes home, never to another site.
  if (!SCREEN_ID.test(screen)) return '/';
  const q = new URLSearchParams(params).toString();
  return `/${screen.replace('.', '/')}${q ? `?${q}` : ''}`;
};

interface Toast { message: string; tone: 'info' | 'success' | 'warning' | 'danger' }
const TONE: Record<Toast['tone'], string> = { info: 'bg-ink', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger' };

/** One page: the screen the server drew, and the calls that keep it up to date without leaving the page. */
export function ScreenClient({ initial, locale, timeZone, preview, mapTiles }: { initial: Answer; locale: string; timeZone: string; preview?: string | undefined; mapTiles?: string | undefined }) {
  const router = useRouter();
  const [screen, setScreen] = useState<Answer>(initial);
  const [toast, setToast] = useState<Toast | undefined>();
  const ctx = { app: APP, platform: 'web', rendererVersion: RENDERER_VERSION, components: registeredIds(), ...(preview && { preview }), locale, timeZone };
  const params = useRef(initial.params);
  const turn = useRef(0);

  useEffect(() => {
    setScreen(initial);
    params.current = initial.params;
  }, [initial]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(undefined), toast.tone === 'danger' ? 8000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const reported = useRef(new Set<string>());
  const call = useCallback(async <T,>(query: string, variables: Record<string, unknown>, key?: string): Promise<T | undefined> => {
    try {
      // The query goes by its hash; the text follows only when the gateway has not seen it yet.
      const { status, body } = await sendPersisted<{ data?: T | null; errors?: { extensions?: { code?: string } }[] }>(query, variables, async (payload) => {
        const response = await fetch('/api/graphql', { method: 'POST', headers: { 'content-type': 'application/json', ...(key && { 'idempotency-key': key }) }, body: JSON.stringify(payload) });
        return { status: response.status, body: (await response.json()) as { data?: T | null; errors?: { extensions?: { code?: string } }[] } };
      });
      if (status === 401 || body.errors?.some((e) => e.extensions?.code === 'SIGN_IN_REQUIRED')) {
        window.location.href = `/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return undefined;
      }
      return body.data ?? undefined;
    } catch {
      return undefined;
    }
  }, []);

  /** Tells the screen service, once for each message, that something on this screen could not be drawn: its owner sees it. */
  const report = (message: string) => {
    if (reported.current.has(message)) return;
    reported.current.add(message);
    void call(REPORT, { input: { screen: screen.id, message }, ctx });
  };

  /** Loads this screen again with other params, and keeps the address in step. Late replies are dropped. */
  const load = useCallback(async (next: Record<string, string>) => {
    const mine = ++turn.current;
    const data = await call<{ screen: Answer }>(SCREEN, { id: screen.id, params: next, ctx });
    if (mine !== turn.current) return;
    if (!data) return void setToast({ message: 'Could not load this. Try again.', tone: 'danger' });
    params.current = data.screen.params;
    setScreen(data.screen);
    window.history.replaceState(null, '', hrefFor(data.screen.id, data.screen.params));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call, screen.id]);

  const app: AppActions = {
    navigate: (to, p) => router.push(hrefFor(to, p)),
    setParams: (p) => load(p),
    refresh: () => load(params.current),
    toast: (message, tone = 'info') => setToast({ message, tone }),
    async lookup(name, input) {
      const data = await call<{ lookup: { data: Record<string, unknown> } | null }>(LOOKUP, { input: { screen: screen.id, variant: screen.variant, version: screen.version, lookup: name, input }, ctx });
      return data?.lookup?.data;
    },
    async submit(name, input, key) {
      const data = await call<{ runAction: SubmitResult }>(ACTION, { input: { screen: screen.id, variant: screen.variant, version: screen.version, action: name, input, key }, ctx }, key);
      return data?.runAction;
    },
  };

  return (
    <>
      <ScreenView screen={screen} app={app} hrefFor={hrefFor} locale={locale} timeZone={timeZone} {...(mapTiles && { mapTiles })} onIssue={(m) => { console.warn('[screen]', m); report(m); }} />
      {screen.info ? (
        <p className="mt-lg text-sm text-muted">
          {screen.id} version {screen.version}{screen.variant ? `, the ${screen.variant} variant` : ''}
          {screen.info.rollout ? ', rolling out' : ''}, built in {String(screen.info.ms)} ms, needs renderer {String(screen.info.minRenderer)}. Request {String(screen.info.requestId).slice(0, 8)}.
        </p>
      ) : null}
      <div className="fixed inset-x-md bottom-md z-10 flex justify-center" role="status">
        {toast ? (
          <div className={`flex max-w-md items-start gap-sm rounded-sm px-md py-sm text-on-accent shadow-lg ${TONE[toast.tone]}`}>
            <p>{toast.message}</p>
            <button type="button" aria-label="Close message" onClick={() => setToast(undefined)} className="min-h-6 min-w-6 opacity-80">✕</button>
          </div>
        ) : null}
      </div>
    </>
  );
}
