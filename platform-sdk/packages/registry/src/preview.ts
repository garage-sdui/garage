import type { Backend, Item, Op } from './backend.js';

/** A preview space is named for a pull request (pr-123) or a short slug. */
export const PREVIEW_SPACE = /^(pr-[0-9]{1,6}|(?!pr-|off$)[a-z][a-z0-9-]{1,29}[a-z0-9])$/;

const prefixOf = (space: string) => `PREVIEW#${space}#`;
const check = (space: string) => {
  if (!PREVIEW_SPACE.test(space)) throw new RangeError(`"${space}" is not a preview space name such as pr-123 or new-help-page`);
};

/**
 * The same storage seen through a preview space: every partition key has `PREVIEW#<space>#` in front, and every
 * item written expires after `ttlDays` (a DynamoDB time-to-live on `expiresAt`, in seconds). An expired item is
 * not read even before the database has removed it. A registry made over this sees an empty registry of its own.
 */
export function previewBackend(base: Backend, space: string, ttlDays = 7): Backend {
  check(space);
  const prefix = prefixOf(space);
  const live = (item: Item) => item.expiresAt === undefined || Number(item.expiresAt) >= Math.floor(Date.now() / 1000);
  const strip = (item: Item): Item => ({ ...item, pk: item.pk.slice(prefix.length) });
  return {
    async get(pk, sk) {
      const item = await base.get(prefix + pk, sk);
      return item && live(item) ? strip(item) : undefined;
    },
    async query(pk, sortPrefix, options) {
      return (await base.query(prefix + pk, sortPrefix, options)).filter(live).map(strip);
    },
    async scan(pkPrefix, sk) {
      return (await base.scan(prefix + pkPrefix, sk)).filter(live).map(strip);
    },
    async write(ops) {
      const expiresAt = Math.floor(Date.now() / 1000 + ttlDays * 86_400);
      const mapped: Op[] = ops.map((op) => ('put' in op ? { ...op, put: { ...op.put, pk: prefix + op.put.pk, expiresAt } } : { ...op, del: { ...op.del, pk: prefix + op.del.pk } }));
      return base.write(mapped);
    },
    async partitions(partitionPrefix) {
      return (await base.partitions(prefix + partitionPrefix)).map((pk) => pk.slice(prefix.length));
    },
  };
}

/** Removes everything in a space, at once (closing a pull request). Returns how many items went. */
export async function dropPreview(base: Backend, space: string): Promise<number> {
  check(space);
  const prefix = prefixOf(space);
  const items: { pk: string; sk: string }[] = [];
  // The registry's sort keys all start with one of these (DynamoDB will not query an empty prefix).
  for (const pk of await base.partitions(prefix)) for (const sortPrefix of ['META', 'V#', 'AUDIT#']) for (const item of await base.query(pk, sortPrefix)) items.push({ pk: item.pk, sk: item.sk });
  for (let i = 0; i < items.length; i += 25) await base.write(items.slice(i, i + 25).map((del) => ({ del })));
  return items.length;
}
