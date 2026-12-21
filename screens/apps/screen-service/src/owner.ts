import type { Registry } from '@garage/registry';

export interface Owner {
  module: string;
  owner: string;
}

/**
 * Who owns a screen: the owner named in its module's file, found from the start of its key (`vehicles.detail~manager`
 * is the vehicles module). Answers are kept for `ttlMs`, so an error log line costs no extra read.
 */
export function createOwnerLookup(registry: Registry, ttlMs = 60_000, now: () => number = Date.now) {
  let cache: { at: number; owners: Map<string, string> } | undefined;
  const owners = async () => {
    if (!cache || now() - cache.at >= ttlMs) cache = { at: now(), owners: new Map((await registry.docs<{ owner?: string }>('module')).map((d) => [d.id, String(d.body.owner ?? '')])) };
    return cache.owners;
  };
  return async (screenKey: string): Promise<Owner | undefined> => {
    const module = /^([a-z][a-z0-9-]*)\./.exec(screenKey)?.[1];
    const owner = module ? (await owners()).get(module) : undefined;
    return module && owner ? { module, owner } : undefined;
  };
}

/** The fields every error line and span carries, so each team can alert on its own screens. */
export const ownerFields = (owner: Owner | undefined): Record<string, string> => (owner ? { 'garage.module': owner.module, 'garage.owner': owner.owner } : {});

export interface ClientError {
  screen: string;
  element?: string;
  message: string;
}

/** What a screen may report about itself: small, and about a screen. Anything else is refused. */
export function readClientError(input: unknown): ClientError {
  if (typeof input !== 'object' || input === null) throw new Error('A report is a screen and a message.');
  if (JSON.stringify(input).length > 2048) throw new Error('A report is at most 2 KB.');
  const { screen, element, message } = input as Record<string, unknown>;
  if (typeof screen !== 'string' || !/^[a-z][a-z0-9-]*\.[a-z0-9-]+(~[a-z0-9-]+)?$/.test(screen)) throw new Error('A report names its screen, such as vehicles.detail.');
  if (typeof message !== 'string' || message.length === 0) throw new Error('A report has a message.');
  if (element !== undefined && (typeof element !== 'string' || element.length > 80)) throw new Error('The element is a short name.');
  return { screen, ...(element !== undefined && { element }), message: message.slice(0, 500) };
}

/** `perMinute` yes answers for each person each minute, then no until the minute is over. People not seen for a minute are forgotten. */
export function createRateLimit(perMinute: number, now: () => number = Date.now) {
  const seen = new Map<string, { since: number; count: number }>();
  const check = (who: string): boolean => {
    if (seen.size > 1000) for (const [key, entry] of seen) if (now() - entry.since >= 60_000) seen.delete(key);
    const entry = seen.get(who);
    if (!entry || now() - entry.since >= 60_000) {
      seen.set(who, { since: now(), count: 1 });
      return true;
    }
    entry.count += 1;
    return entry.count <= perMinute;
  };
  return Object.assign(check, { size: () => seen.size });
}
