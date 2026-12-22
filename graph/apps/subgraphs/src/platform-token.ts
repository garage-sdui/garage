const KEEP_MS = 20 * 60_000;

/**
 * Calls another service as the platform team. The token is kept for twenty minutes, so a publish does not sign
 * in each time. A token that is refused is dropped and the call made once more: the identity service may have
 * started again with a new key.
 */
export function createPlatformCall(identityUrl: string, secret: string) {
  let held: { token: string; until: number } | undefined;
  async function token(): Promise<string> {
    if (held && held.until > Date.now()) return held.token;
    const response = await fetch(`${identityUrl}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'team-platform', secret }) });
    if (!response.ok) throw new Error(`The identity service answered ${response.status}.`);
    const answer = (await response.json()) as { token: string };
    held = { token: answer.token, until: Date.now() + KEEP_MS };
    return answer.token;
  }
  const post = async (url: string, body: unknown) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await token()}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  return async function call(url: string, body: unknown): Promise<Response> {
    const response = await post(url, body);
    if (response.status !== 401) return response;
    held = undefined;
    return post(url, body);
  };
}
