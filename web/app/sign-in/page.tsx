import type { Metadata } from 'next';
import { identity } from '../../src/gateway';
import { safeNext } from '../../src/origin';

export const metadata: Metadata = { title: 'Sign in' };
export const dynamic = 'force-dynamic';

interface Person { id: string; name: string; business: string; role: string; ns: string; description: string }

export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next, '/');
  const people = (await fetch(`${identity()}/people`, { cache: 'no-store' }).then((r) => r.json()).catch(() => [])) as Person[];
  const customers = people.filter((p) => !p.ns);
  return (
    <div className="flex max-w-2xl flex-col gap-lg">
      <div>
        <h1 className="font-display text-2xl">Sign in</h1>
        <p className="mt-1 text-muted">These are made-up people. Pick one to see the app as they would.</p>
      </div>
      {people.length === 0 ? <p role="alert" className="rounded-sm border-l-4 border-danger bg-danger-tint p-md">The sign-in service is not answering yet.</p> : null}
      <ul className="flex flex-col gap-sm">
        {customers.map((p) => (
          <li key={p.id}>
            <form action="/api/auth/sign-in" method="post" className="flex flex-wrap items-center justify-between gap-md rounded-sm border border-line bg-surface p-md">
              <input type="hidden" name="person" value={p.id} />
              <input type="hidden" name="next" value={next} />
              <div className="min-w-0 flex-1"><p className="font-semibold">{p.name} <span className="font-normal text-muted">· {p.business}, {p.role}</span></p><p className="text-sm text-muted">{p.description}</p></div>
              <button className="min-h-11 rounded-full bg-accent px-lg font-semibold text-on-accent">Sign in as {p.name}</button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
