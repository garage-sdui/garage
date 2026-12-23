import { COLORS, RADIUS, SPACE } from '@garage/design-tokens/native';
import { ScreenView, registeredIds } from '@garage/components-native';
import type { AppActions, Me, ScreenAnswer, SubmitResult } from '@garage/renderer';
import { RENDERER_VERSION, sendPersisted } from '@garage/screen-schema';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { plain, secure } from './storage';
import { registerDomains } from './domains';

// A phone reaches this computer at its own address; the Android emulator at 10.0.2.2.
const HOST = Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1';
const GATEWAY = process.env.EXPO_PUBLIC_GATEWAY_URL ?? `http://${HOST}:5400/graphql`;
const IDENTITY = process.env.EXPO_PUBLIC_IDENTITY_URL ?? `http://${HOST}:5430`;
const TIMEOUT_MS = 12_000;
const APP = 'garage-driver';
/** Pretend to be an older app, to see fallbacks and older versions: ?renderer=1.0.0 in the browser. */
const RENDERER = (Platform.OS === 'web' && typeof location !== 'undefined' && new URLSearchParams(location.search).get('renderer')) || RENDERER_VERSION;
registerDomains();
const CTX = { app: APP, platform: Platform.OS, rendererVersion: RENDERER, components: registeredIds(), appVersion: '0.1.0', locale: 'en-US', timeZone: 'UTC' };

type Answer = ScreenAnswer & { info?: { offlineActions?: string[]; [k: string]: unknown } };
interface Entry { screen: string; params: Record<string, string> }
interface Queued { screen: string; variant?: string | null; version: number; action: string; input: Record<string, unknown>; key: string; at: number }
type Load = { state: 'loading' } | { state: 'ready'; screen: Answer; cachedAt?: number } | { state: 'failed'; message: string; code?: string };

const SCREEN = 'query Screen($id: ID!, $params: JSON, $ctx: ClientContext!) { screen(id: $id, params: $params, ctx: $ctx) { id version variant title params layout maxAgeSec info } }';
const NAV = 'query Nav($ctx: ClientContext!) { navigation(ctx: $ctx) { start items { label screen } } me { sub name tenant role permissions } }';
/** What was already reported, so a screen that fails on every redraw is reported once. */
const reportedIssues = new Set<string>();
const REPORT = 'mutation Report($input: ClientErrorInput!, $ctx: ClientContext!) { reportClientError(input: $input, ctx: $ctx) }';
const ACTION = 'mutation Run($input: RunActionInput!, $ctx: ClientContext!) { runAction(input: $input, ctx: $ctx) { ok message fieldProblems { field message } navigate { screen params } refresh } }';
const LOOKUP = 'query Lookup($input: LookupInput!, $ctx: ClientContext!) { lookup(input: $input, ctx: $ctx) { data } }';

class NetworkError extends Error {}
let token: string | undefined;

async function gql<T>(query: string, variables: Record<string, unknown>, key?: string): Promise<T> {
  type Body = { data?: T | null; errors?: { message: string; extensions?: { code?: string } }[] };
  let status: number;
  let body: Body;
  try {
    // The query goes by its hash, which keeps each call small; the text follows only when the gateway has not seen it yet.
    ({ status, body } = await sendPersisted<Body>(query, variables, async (payload) => {
      const response = await fetch(GATEWAY, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token ?? ''}`, ...(key && { 'idempotency-key': key }) }, body: JSON.stringify(payload), signal: AbortSignal.timeout(TIMEOUT_MS) });
      return { status: response.status, body: (await response.json().catch(() => ({}))) as Body };
    }));
  } catch {
    throw new NetworkError('No answer. Check your connection.');
  }
  if (status === 401) throw Object.assign(new Error('Sign in first.'), { code: 'SIGN_IN_REQUIRED' });
  if (!body.data) throw Object.assign(new Error(body.errors?.[0]?.message ?? `The service answered ${status}`), { code: body.errors?.[0]?.extensions?.code });
  return body.data;
}

const keyOf = (me: Me, e: Entry) => `cache:${me.sub}:${me.tenant}:${e.screen}:${JSON.stringify(Object.entries(e.params).sort())}`;
const SESSION_KEY = 'session:last';
const queueKey = (me: Me) => `queue:${me.sub}:${me.tenant}`;

interface Toast { message: string; tone: 'info' | 'success' | 'warning' | 'danger' }
const TONE = { info: COLORS.ink, success: COLORS.success, warning: COLORS.warning, danger: COLORS.danger } as const;

export function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Shell />
    </SafeAreaProvider>
  );
}

function Shell() {
  const insets = useSafeAreaInsets();
  const [me, setMe] = useState<Me | undefined>();
  const [ready, setReady] = useState(false);
  const [nav, setNav] = useState<{ start: string; items: { label: string; screen: string }[] } | undefined>();
  const [stack, setStack] = useState<Entry[]>([]);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<Toast | undefined>();
  const [queued, setQueued] = useState(0);
  const turn = useRef(0);
  const here = stack[stack.length - 1];

  const say = (message: string, tone: Toast['tone'] = 'info') => {
    setToast({ message, tone });
    if (Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(message);
  };
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(undefined), toast.tone === 'danger' ? 8000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // ---- sign in ----
  const start = useCallback(async () => {
    token = (await secure.get('token')) ?? undefined;
    if (token) {
      try {
        const n = await gql<{ navigation: NonNullable<typeof nav>; me: Me }>(NAV, { ctx: CTX });
        setMe(n.me);
        setNav(n.navigation);
        setStack([{ screen: n.navigation.start, params: {} }]);
        // Kept so the app can open with no signal and still show what was saved.
        await plain.setItem(SESSION_KEY, JSON.stringify({ me: n.me, nav: n.navigation }));
        const initial = await Linking.getInitialURL();
        if (initial) openLink(initial, n.navigation);
      } catch (e) {
        if ((e as { code?: string }).code === 'SIGN_IN_REQUIRED') await secure.del('token');
        else if (e instanceof NetworkError) {
          const saved = JSON.parse((await plain.getItem(SESSION_KEY)) ?? 'null') as { me: Me; nav: NonNullable<typeof nav> } | null;
          if (saved) {
            setMe(saved.me);
            setNav(saved.nav);
            setStack([{ screen: saved.nav.start, params: {} }]);
          }
          say('You are offline. Showing what was saved.', 'warning');
        }
      }
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void start(); }, [start]);

  const signIn = async (person: string) => {
    try {
      const r = await fetch(`${IDENTITY}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person }), signal: AbortSignal.timeout(TIMEOUT_MS) });
      const body = (await r.json()) as { token: string };
      await secure.set('token', body.token);
      token = body.token;
      await start();
    } catch {
      say('Could not sign in. Check your connection.', 'danger');
    }
  };
  const signOut = async () => {
    // What was saved for this person goes with them.
    if (me) for (const k of (await plain.getAllKeys()).filter((k) => k.endsWith(`:${me.sub}:${me.tenant}`) || k.startsWith(`cache:${me.sub}:${me.tenant}:`))) await plain.removeItem(k);
    await secure.del('token');
    await plain.removeItem(SESSION_KEY);
    token = undefined;
    setMe(undefined);
    setNav(undefined);
    setStack([]);
    setLoad({ state: 'loading' });
  };

  // ---- loading a screen, with a saved copy for when there is no signal ----
  const open = useCallback(async (entry: Entry, keep = false) => {
    if (!me) return;
    const mine = ++turn.current;
    try {
      const data = await gql<{ screen: Answer }>(SCREEN, { id: entry.screen, params: entry.params, ctx: CTX });
      if (mine !== turn.current) return;
      setLoad({ state: 'ready', screen: data.screen });
      void plain.setItem(keyOf(me, entry), JSON.stringify({ at: Date.now(), screen: data.screen }));
    } catch (e) {
      if (mine !== turn.current) return;
      const code = (e as { code?: string }).code;
      if (code === 'SIGN_IN_REQUIRED') return void signOut();
      if (e instanceof NetworkError) {
        const saved = await plain.getItem(keyOf(me, entry));
        if (saved) {
          const { at, screen } = JSON.parse(saved) as { at: number; screen: Answer };
          return void setLoad({ state: 'ready', screen, cachedAt: at });
        }
      }
      if (keep) return void say('Could not refresh. Try again.', 'danger');
      setLoad({ state: 'failed', message: (e as Error).message, ...(code && { code }) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
  useEffect(() => { if (here && me) void open(here); }, [here, me, open]);

  // ---- actions waiting for a signal ----
  const flushing = useRef(false);
  const flush = useCallback(async () => {
    if (!me || flushing.current) return;
    flushing.current = true;
    try {
      const list = JSON.parse((await plain.getItem(queueKey(me))) ?? '[]') as Queued[];
      const left: Queued[] = [];
      for (const q of list) {
        try {
          const d = await gql<{ runAction: SubmitResult }>(ACTION, { input: { screen: q.screen, variant: q.variant, version: q.version, action: q.action, input: q.input, key: q.key }, ctx: CTX }, q.key);
          if (!d.runAction.ok) say(`A request you made offline was not accepted: ${d.runAction.message ?? d.runAction.fieldProblems[0]?.message ?? 'it was refused'}`, 'danger');
          else say('Your saved request was sent.', 'success');
        } catch (e) {
          // Whatever went wrong, the request stays saved: a lost one would be worse than a late one. The person is told.
          left.push(q);
          if (!(e instanceof NetworkError)) say(`A saved request could not be sent: ${(e as Error).message}. It stays saved.`, 'warning');
        }
      }
      // Requests saved while this ran are kept too.
      const now = JSON.parse((await plain.getItem(queueKey(me))) ?? '[]') as Queued[];
      const added = now.filter((n) => !list.some((l) => l.key === n.key));
      const keep = [...left, ...added];
      await plain.setItem(queueKey(me), JSON.stringify(keep));
      setQueued(keep.length);
    } finally {
      flushing.current = false;
    }
  }, [me]);
  useEffect(() => {
    if (!me) return;
    void flush();
    const t = setInterval(() => void flush(), 15_000);
    return () => clearInterval(t);
  }, [me, flush]);

  // ---- going places ----
  const push = (screen: string, params: Record<string, string> = {}) => setStack((s) => [...s, { screen, params }]);
  const back = () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  const tab = (screen: string) => setStack([{ screen, params: {} }]);
  const openLink = (url: string, n = nav) => {
    // garage://orders/detail?id=7 is the screen orders.detail.
    const m = /^[a-z]+:\/\/([^?]*)\??(.*)$/.exec(url);
    const segments = m?.[1]?.split('/').filter(Boolean) ?? [];
    if (segments.length >= 2 && n) setStack([{ screen: `${segments[0]}.${segments.slice(1).join('-')}`, params: Object.fromEntries(new URLSearchParams(m?.[2] ?? '')) }]);
  };
  useEffect(() => { const sub = Linking.addEventListener('url', (e) => openLink(e.url)); return () => sub.remove(); });

  const screen = load.state === 'ready' ? load.screen : undefined;
  const app: AppActions = {
    navigate: (to, params) => push(to, params),
    setParams: (params) => { if (here) setStack((s) => [...s.slice(0, -1), { screen: here.screen, params }]); },
    refresh: () => (here ? open(here, true) : undefined),
    toast: (m, t) => say(m, t ?? 'info'),
    async lookup(name, input) {
      if (!screen) return undefined;
      try {
        return (await gql<{ lookup: { data: Record<string, unknown> } }>(LOOKUP, { input: { screen: screen.id, variant: screen.variant, version: screen.version, lookup: name, input }, ctx: CTX })).lookup.data;
      } catch {
        return undefined;
      }
    },
    async submit(name, input, key): Promise<SubmitResult | undefined> {
      if (!screen) return undefined;
      const payload = { screen: screen.id, variant: screen.variant, version: screen.version, action: name, input, key };
      try {
        return (await gql<{ runAction: SubmitResult }>(ACTION, { input: payload, ctx: CTX }, key)).runAction;
      } catch (e) {
        // No signal: an action that says it is safe to send later waits, and is sent once, with the same key.
        if (e instanceof NetworkError && me && screen.info?.offlineActions?.includes(name)) {
          const list = JSON.parse((await plain.getItem(queueKey(me))) ?? '[]') as Queued[];
          list.push({ ...payload, at: Date.now() });
          await plain.setItem(queueKey(me), JSON.stringify(list));
          setQueued(list.length);
          return { ok: true, message: 'Saved. We will send it when you are back online.', fieldProblems: [], refresh: false };
        }
        return undefined;
      }
    },
  };

  if (!ready) return <View style={st.center}><ActivityIndicator color={COLORS.accent} /></View>;
  if (!me) return <SignIn onPick={signIn} toast={toast} />;

  return (
    <SafeAreaView style={st.frame} edges={['top', 'left', 'right']}>
      <View style={st.header}>
        <View style={st.row}>
          {stack.length > 1 ? <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={st.touch}><Text style={st.back}>‹ Back</Text></Pressable> : <Text style={st.brand} accessibilityRole="header">Garage</Text>}
          <Pressable accessibilityRole="button" onPress={signOut} style={st.touch}><Text style={st.small}>{me.name} · Sign out</Text></Pressable>
        </View>
        {nav ? <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={{ gap: SPACE.md }}>{nav.items.map((i) => {
          const on = stack[0]?.screen === i.screen;
          return <Pressable key={i.screen} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => tab(i.screen)} style={st.touch}><Text style={[st.tab, on && st.tabOn]}>{i.label}</Text></Pressable>;
        })}</ScrollView> : null}
      </View>

      {queued > 0 ? <Text style={st.banner} accessibilityLiveRegion="polite">{queued} request{queued === 1 ? '' : 's'} waiting to be sent</Text> : null}
      {load.state === 'ready' && load.cachedAt ? <Text style={st.banner} accessibilityLiveRegion="polite">Saved at {new Date(load.cachedAt).toISOString().slice(11, 16)} UTC. You are offline.</Text> : null}

      <ScrollView contentContainerStyle={[st.page, { paddingBottom: 24 + insets.bottom }]} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); if (here) await open(here, true); await flush(); setRefreshing(false); }} tintColor={COLORS.accent} colors={[COLORS.accent]} />}>
        {load.state === 'loading' ? <ActivityIndicator color={COLORS.accent} accessibilityLabel="Loading" /> : null}
        {load.state === 'failed' ? (
          <View style={st.failed} accessibilityRole="alert">
            <Text style={st.failTitle}>{load.code === 'FORBIDDEN' ? "You can't open this page" : load.code === 'UPDATE_REQUIRED' ? 'Update the app' : 'This page could not be loaded'}</Text>
            <Text style={st.body}>{load.message}</Text>
            <Pressable accessibilityRole="button" onPress={() => here && void open(here)} style={st.retry}><Text style={st.retryText}>Try again</Text></Pressable>
          </View>
        ) : null}
        {screen ? <ScreenView key={`${screen.id}:${screen.version}`} screen={screen} app={app} onIssue={(m) => { console.warn('[screen]', m); if (reportedIssues.has(`${screen.id}|${m}`)) return; reportedIssues.add(`${screen.id}|${m}`); void gql(REPORT, { input: { screen: screen.id, message: m }, ctx: CTX }).catch(() => undefined); }} /> : null}
      </ScrollView>

      {toast ? <View style={[st.toast, { bottom: insets.bottom + 16, backgroundColor: TONE[toast.tone] }]} accessibilityLiveRegion="polite"><Text style={st.toastText}>{toast.message}</Text><Pressable accessibilityRole="button" accessibilityLabel="Close message" hitSlop={8} onPress={() => setToast(undefined)}><Text style={st.toastText}>✕</Text></Pressable></View> : null}
    </SafeAreaView>
  );
}

function SignIn({ onPick, toast }: { onPick: (person: string) => void; toast?: Toast | undefined }) {
  const [people, setPeople] = useState<{ id: string; name: string; business: string; role: string; ns: string; description: string }[] | undefined>();
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    fetch(`${IDENTITY}/people`, { signal: AbortSignal.timeout(TIMEOUT_MS) }).then((r) => r.json()).then(setPeople).catch(() => setProblem(true));
  }, []);
  return (
    <SafeAreaView style={[st.frame, { backgroundColor: COLORS.paper }]}>
      <ScrollView contentContainerStyle={st.page}>
        <Text style={st.title} accessibilityRole="header">Sign in</Text>
        <Text style={st.body}>These are made-up people. Pick one.</Text>
        {problem ? <Text style={st.err} accessibilityRole="alert">The sign-in service did not answer. Check your connection.</Text> : null}
        {(people ?? []).filter((p) => !p.ns).map((p) => (
          <Pressable key={p.id} accessibilityRole="button" onPress={() => onPick(p.id)} style={st.person}>
            <Text style={st.personName}>{p.name} · {p.business}</Text><Text style={st.small2}>{p.description}</Text>
          </Pressable>
        ))}
        {toast ? <Text style={st.err} accessibilityRole="alert">{toast.message}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  frame: { flex: 1, backgroundColor: COLORS.accentStrong },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.paper },
  header: { paddingHorizontal: 20, paddingVertical: 8, backgroundColor: COLORS.accentStrong, gap: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  touch: { minHeight: 44, justifyContent: 'center' },
  brand: { color: COLORS.onAccent, fontFamily: 'serif', fontSize: 22 },
  back: { color: COLORS.onAccent, fontSize: 18, fontWeight: '600' },
  small: { color: COLORS.onAccent, fontSize: 13 },
  tab: { color: COLORS.onAccent, opacity: 0.8, fontWeight: '600', fontSize: 16 },
  tabOn: { opacity: 1, textDecorationLine: 'underline' },
  banner: { backgroundColor: COLORS.warningTint, color: COLORS.ink, paddingHorizontal: 20, paddingVertical: 8, fontSize: 14 },
  page: { flexGrow: 1, padding: 20, gap: 16, backgroundColor: COLORS.paper },
  body: { color: COLORS.ink, fontSize: 16, lineHeight: 24 },
  title: { color: COLORS.ink, fontFamily: 'serif', fontSize: 28 },
  err: { color: COLORS.danger, fontWeight: '600' },
  failed: { gap: 8, padding: 16, borderWidth: 1, borderColor: COLORS.danger, borderRadius: RADIUS.sm, backgroundColor: COLORS.surface },
  failTitle: { color: COLORS.ink, fontWeight: '600', fontSize: 18 },
  retry: { alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 20, justifyContent: 'center', borderRadius: 999, backgroundColor: COLORS.accent },
  retryText: { color: COLORS.onAccent, fontWeight: '600' },
  person: { minHeight: 44, padding: 16, borderWidth: 1, borderColor: COLORS.line, borderRadius: RADIUS.sm, backgroundColor: COLORS.surface, gap: 4 },
  personName: { color: COLORS.ink, fontWeight: '600', fontSize: 17 },
  small2: { color: COLORS.muted, fontSize: 14 },
  toast: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: 14, borderRadius: RADIUS.sm },
  toastText: { color: COLORS.onAccent, fontSize: 15, flexShrink: 1 },
});
