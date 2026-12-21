import { debugHttp } from '@garage/subgraph-kit/debug';
import { cookies } from 'next/headers';

export const COOKIE = 'garage_studio_token';
export const screensUrl = () => process.env.SCREENS_URL ?? 'http://127.0.0.1:5410';
export const identityUrl = () => process.env.IDENTITY_URL ?? 'http://127.0.0.1:5430';

export interface Who { sub: string; name: string; ns: string; permissions: string[] }

export async function token() {
  return (await cookies()).get(COOKIE)?.value;
}

export function decode(t: string): Who | undefined {
  try {
    const p = JSON.parse(Buffer.from(t.split('.')[1]!, 'base64url').toString()) as Record<string, unknown>;
    if (typeof p.exp === 'number' && p.exp * 1000 < Date.now()) return undefined;
    return { sub: String(p.sub), name: String(p.name), ns: String(p.ns ?? ''), permissions: Array.isArray(p.permissions) ? p.permissions.map(String) : [] };
  } catch {
    return undefined;
  }
}

export async function whoami() {
  const t = await token();
  return t ? decode(t) : undefined;
}

/** A call to the registry as the signed-in person. */
export async function registry<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ ok: boolean; status: number; data: T }> {
  const t = await token();
  const started = Date.now();
  const response = await fetch(`${screensUrl()}/registry${path}`, {
    method: init.method ?? 'GET', cache: 'no-store',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${t ?? ''}` },
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => undefined);
  if (!response) {
    debugHttp({ route: 'studio → screen service', method: init.method ?? 'GET', path: `/registry${path}`, status: 503, ms: Date.now() - started, request: init.body, answer: 'no answer' });
    return { ok: false, status: 503, data: { message: 'The screen service did not answer.' } as T };
  }
  const data = (await response.json().catch(() => ({}))) as T;
  // The studio draws on the server too: with GARAGE_DEBUG=http (or all) each registry call shows here.
  debugHttp({ route: 'studio → screen service', method: init.method ?? 'GET', path: `/registry${path}`, status: response.status, ms: Date.now() - started, request: init.body, answer: data });
  return { ok: response.ok, status: response.status, data };
}
