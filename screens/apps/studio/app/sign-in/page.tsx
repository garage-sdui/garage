import type { Metadata } from 'next';
import { identityUrl } from '../../src/server';

export const metadata: Metadata = { title: 'Sign in' };
export const dynamic = 'force-dynamic';

export default async function SignIn() {
  const people = (await fetch(`${identityUrl()}/people`, { cache: 'no-store' }).then((r) => r.json()).catch(() => [])) as { id: string; name: string; business: string; role: string; ns: string; description: string }[];
  const staff = people.filter((p) => p.ns || p.role === 'manager');
  return (
    <div className="flex max-w-2xl flex-col gap-lg">
      <h1 className="font-display text-2xl">Sign in to the studio</h1>
      <p className="text-muted">Teams edit and publish only their own screens. A manager can look, but not change anything.</p>
      <ul className="flex flex-col gap-sm">
        {staff.map((p) => (
          <li key={p.id}>
            <form action="/api/auth/sign-in" method="post" className="flex flex-wrap items-center justify-between gap-md rounded-sm border border-line bg-surface p-md">
              <input type="hidden" name="person" value={p.id} />
              <div className="min-w-0 flex-1"><p className="font-semibold">{p.name} <span className="font-normal text-muted">· {p.business}</span></p><p className="text-sm text-muted">{p.description}</p></div>
              <button className="min-h-11 rounded-full bg-accent px-lg font-semibold text-on-accent">Sign in as {p.name}</button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
