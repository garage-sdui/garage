import { OpenFeature } from '@openfeature/server-sdk';
import { OFREPProvider } from '@openfeature/ofrep-provider';
import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';

/**
 * Feature flags through OpenFeature. The code asks OpenFeature; the provider asks the flag service
 * over OFREP, the open protocol. A flag nobody has set is off. If the service does not answer, the
 * last value we knew is used, and off before that.
 */
export async function createFlags(url: string | undefined, log: Logger) {
  const domain = `garage-${randomUUID()}`;
  const last = new Map<string, boolean>();
  if (url) {
    try {
      await OpenFeature.setProviderAndWait(domain, new OFREPProvider({ baseUrl: url }));
    } catch (error) {
      log.warn({ error: error instanceof Error ? error.message : String(error) }, 'the flag service is not ready: flags are off until it answers');
    }
  }
  const client = OpenFeature.getClient(domain);
  return {
    /** The flags for one request: each key is asked once, so the whole screen agrees. */
    forRequest(context: { sub: string; tenant: string; role: string }) {
      const asked = new Map<string, Promise<boolean>>();
      return (key: string) => {
        const cached = asked.get(key);
        if (cached) return cached;
        const answer = client
          .getBooleanDetails(key, false, { targetingKey: context.sub, tenant: context.tenant, role: context.role })
          .then((details) => {
            // A flag nobody set is off, whatever it was before. Only a service that does not answer falls back to the last value known.
            if (details.errorCode === 'FLAG_NOT_FOUND') { last.set(key, false); return false; }
            if (details.errorCode) return last.get(key) ?? false;
            last.set(key, details.value);
            return details.value;
          })
          .catch(() => last.get(key) ?? false);
        asked.set(key, answer);
        return answer;
      };
    },
  };
}
export type Flags = Awaited<ReturnType<typeof createFlags>>;
