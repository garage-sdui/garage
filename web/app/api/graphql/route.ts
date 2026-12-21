import { debugGraphql } from '@garage/subgraph-kit/debug';
import { cookies } from 'next/headers';
import { COOKIE } from '../../../src/gateway';
import { ownOrigin } from '../../../src/origin';

/** The browser talks only to this site. This adds the token and passes the call to the gateway. */
export async function POST(request: Request) {
  if (!ownOrigin(request)) return Response.json({ errors: [{ message: 'Wrong origin.' }] }, { status: 403 });
  if (!request.headers.get('content-type')?.includes('application/json')) return Response.json({ errors: [{ message: 'JSON only.' }] }, { status: 415 });
  const text = await request.text();
  if (text.length > 100_000) return Response.json({ errors: [{ message: 'Too large.' }] }, { status: 413 });
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return Response.json({ errors: [{ message: 'Sign in first.', extensions: { code: 'SIGN_IN_REQUIRED' } }] }, { status: 401 });
  const started = Date.now();
  try {
    const answer = await fetch(process.env.GATEWAY_URL ?? 'http://127.0.0.1:5400/graphql', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(request.headers.get('idempotency-key') && { 'idempotency-key': request.headers.get('idempotency-key')! }) }, body: text, signal: AbortSignal.timeout(12_000) });
    // With GARAGE_DEBUG the call, and what came back, are printed here: this is the browser's own call (an action, a form),
    // which the network tab shows only as a call to this site, not as the query the gateway got.
    const raw = await answer.text();
    let sent: { query?: string; variables?: unknown } = {};
    try { sent = JSON.parse(text) as typeof sent; } catch { /* not JSON: nothing to show */ }
    let parsed: unknown = raw;
    try { parsed = JSON.parse(raw); } catch { /* shown as text */ }
    debugGraphql({ route: 'browser → web → gateway', query: sent.query ?? '(no query)', variables: sent.variables, status: answer.status, ms: Date.now() - started, traceId: answer.headers.get('x-trace-id') ?? undefined, answer: parsed });
    return new Response(raw, { status: answer.status, headers: { 'content-type': 'application/json' } });
  } catch {
    return Response.json({ errors: [{ message: 'The service did not answer.', extensions: { code: 'UNAVAILABLE' } }] }, { status: 502 });
  }
}
