import { RENDERER_VERSION } from '@garage/screen-schema';
import type { Me, ScreenAnswer } from '@garage/renderer';
import { debugGraphql } from '@garage/subgraph-kit/debug';
import { cookies, headers } from 'next/headers';
import { componentIds } from './componentIds';
import { PREVIEW_COOKIE, previewFrom } from './preview';

export const COOKIE = 'garage_token';
const gateway = () => process.env.GATEWAY_URL ?? 'http://127.0.0.1:5400/graphql';
export const identity = () => process.env.IDENTITY_URL ?? 'http://127.0.0.1:5430';
export const APP = 'garage-web';

export const SCREEN = 'query Screen($id: ID!, $params: JSON, $ctx: ClientContext!) { screen(id: $id, params: $params, ctx: $ctx) { id version variant title params layout maxAgeSec info } }';
export const NAV = 'query Nav($ctx: ClientContext!) { navigation(ctx: $ctx) { start items { label screen } } me { sub name tenant role permissions } }';
export const ACTION = 'mutation Run($input: RunActionInput!, $ctx: ClientContext!) { runAction(input: $input, ctx: $ctx) { ok message fieldProblems { field message } navigate { screen params } refresh } }';

export async function clientContext() {
  const accept = (await headers()).get('accept-language')?.split(',')[0]?.split(';')[0]?.trim();
  const preview = previewFrom((await cookies()).get(PREVIEW_COOKIE)?.value);
  return { app: APP, platform: 'web', rendererVersion: RENDERER_VERSION, components: componentIds(), ...(preview && { preview }), locale: accept && /^[A-Za-z-]{2,10}$/.test(accept) ? accept : 'en-US', timeZone: 'UTC' };
}

export class GatewayError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export async function ask<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) throw new GatewayError('SIGN_IN_REQUIRED', 'Sign in first.');
  let body: { data?: T | null; errors?: { message: string; extensions?: { code?: string } }[] };
  const started = Date.now();
  let status = 0;
  try {
    const response = await fetch(gateway(), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ query, variables }), cache: 'no-store', signal: AbortSignal.timeout(9000) });
    status = response.status;
    if (response.status === 401) {
      debugGraphql({ route: 'web → gateway', query, variables, status, ms: Date.now() - started, traceId: response.headers.get('x-trace-id') ?? undefined, answer: 'signed out' });
      throw new GatewayError('SIGN_IN_REQUIRED', 'Sign in first.');
    }
    body = (await response.json()) as typeof body;
    // The page is drawn on the server, so its queries never show in the browser. With GARAGE_DEBUG they show here.
    debugGraphql({ route: 'web → gateway', query, variables, status, ms: Date.now() - started, traceId: response.headers.get('x-trace-id') ?? undefined, answer: body });
  } catch (error) {
    if (error instanceof GatewayError) throw error;
    debugGraphql({ route: 'web → gateway', query, variables, status: status || 503, ms: Date.now() - started, answer: `no answer: ${error instanceof Error ? error.message : String(error)}` });
    throw new GatewayError('UNAVAILABLE', 'The service did not answer.');
  }
  if (!body.data) {
    const first = body.errors?.[0];
    throw new GatewayError(first?.extensions?.code ?? 'UNAVAILABLE', first?.message ?? 'Something went wrong.');
  }
  return body.data;
}

export const fetchScreen = async (id: string, params: Record<string, string>) =>
  (await ask<{ screen: ScreenAnswer & { info: Record<string, unknown> } }>(SCREEN, { id, params, ctx: await clientContext() })).screen;
export const fetchNav = async () => ask<{ navigation: { start: string; items: { label: string; screen: string }[] }; me: Me }>(NAV, { ctx: await clientContext() });

/** /orders/detail is the screen orders.detail. */
export const screenOfPath = (segments: string[]) => (segments.length >= 2 && segments.every((s) => /^[a-z0-9-]+$/.test(s)) ? `${segments[0]}.${segments.slice(1).join('-')}` : undefined);
export const pathOfScreen = (screen: string) => `/${screen.replace('.', '/')}`;
