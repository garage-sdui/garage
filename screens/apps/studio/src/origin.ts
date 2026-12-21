const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Whether a request comes from this site's own pages; its Origin when it does. Next.js names itself
 * localhost whatever the address bar says, so a page opened at 127.0.0.1 looks like another site. For
 * this computer's own names the Host header says where the page really is. Any other name is not taken
 * from Host, because a site whose name was pointed at this computer would send a matching one.
 */
export function ownOrigin(request: Request): string | undefined {
  const origin = request.headers.get('origin');
  if (!origin || !URL.canParse(origin)) return undefined;
  if (origin === new URL(request.url).origin) return origin;
  const { hostname, host } = new URL(origin);
  return LOCAL.has(hostname) && host === request.headers.get('host') ? origin : undefined;
}

/** Only a path inside this site: never another address. */
export const safeNext = (value: unknown, fallback = '/') => (typeof value === 'string' && /^\/(?![/\\])[A-Za-z0-9/_?=&.%~-]*$/.test(value) ? value : fallback);
