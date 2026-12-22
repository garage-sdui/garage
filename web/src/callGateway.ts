import { sendPersisted } from '@garage/screen-schema';

interface Body<T> { data?: T | null; errors?: { message: string; extensions?: { code?: string } }[] }
/** `data` may come with `errors`: one team's part can fail while the rest arrives. No `data` means the call failed. */
export interface Answer<T> { data?: T; errors: string[] }

/**
 * Asks the graph from the browser, for a native page. The call goes to this site, which adds the person's token and
 * passes it to the gateway: the same way every server-driven page takes. It never throws. Someone whose sign-in has
 * run out is taken to sign in, and comes back to this page.
 */
export async function callGateway<T>(query: string, variables: Record<string, unknown> = {}, idempotencyKey?: string): Promise<Answer<T>> {
  try {
    const { status, body } = await sendPersisted<Body<T>>(query, variables, async (payload) => {
      const response = await fetch('/api/graphql', { method: 'POST', headers: { 'content-type': 'application/json', ...(idempotencyKey && { 'idempotency-key': idempotencyKey }) }, body: JSON.stringify(payload) });
      return { status: response.status, body: (await response.json()) as Body<T> };
    });
    if (status === 401 || body.errors?.some((e) => e.extensions?.code === 'SIGN_IN_REQUIRED')) window.location.href = `/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    return { ...(body.data && { data: body.data }), errors: (body.errors ?? []).map((e) => e.message) };
  } catch {
    return { errors: ['No answer. Check your connection.'] };
  }
}
