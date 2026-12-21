import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { registry, whoami } from '../../src/server';

export const metadata: Metadata = { title: 'Graph' };
export const dynamic = 'force-dynamic';

export default async function Graph() {
  if (!(await whoami())) redirect('/sign-in');
  const out = await registry<{ subgraphs: { name: string; version: number; url: string; sdl: string }[]; errors: string[] }>('/graph');
  const screens = await registry<{ key: string }[]>('/screens');
  const subgraphs = out.data.subgraphs ?? [];
  const types = subgraphs.flatMap((s) => [...s.sdl.matchAll(/^(?:extend\s+)?type\s+(\w+)[^{]*\{([^}]*)\}/gm)].map((m) => ({ owner: s.name, name: m[1]!, fields: m[2]!.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('"') && !l.startsWith('#')).map((l) => l.split(/[:(]/)[0]!.trim()) })));
  void screens;
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-2xl">The graph</h1>
      <p className="text-muted">Every team adds its own types. A type can be extended by another team, such as Order by billing.</p>
      {out.data.errors?.length ? <ul role="alert" className="rounded-sm border-l-4 border-danger bg-danger-tint p-md">{out.data.errors.map((e) => <li key={e}>{e}</li>)}</ul> : null}
      <ul className="flex flex-wrap gap-sm">{subgraphs.map((s) => <li key={s.name} className="rounded-full bg-blush px-md py-1 text-sm"><strong>{s.name}</strong> v{s.version}</li>)}</ul>
      <div className="grid gap-md md:grid-cols-2">
        {types.filter((t) => !['Query', 'Mutation'].includes(t.name)).map((t, i) => (
          <section key={`${t.owner}-${t.name}-${i}`} className="rounded-sm border border-line bg-surface p-md"><h2 className="font-display text-lg">{t.name} <span className="text-sm text-muted">owned by {t.owner}</span></h2><p className="mt-1 text-sm">{t.fields.join(', ')}</p></section>
        ))}
      </div>
    </div>
  );
}
