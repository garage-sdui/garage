import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { registry, whoami } from '../../src/server';

export const metadata: Metadata = { title: 'Graph' };
export const dynamic = 'force-dynamic';

interface Subgraph { name: string; version: number; url: string; sdl: string }

function Schema({ id, title, note, sdl }: { id: string; title: React.ReactNode; note: React.ReactNode; sdl: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex flex-col gap-sm">
      <h2 id={`${id}-title`} className="font-display text-lg">{title}</h2>
      <p className="text-sm text-muted">{note}</p>
      {/* Focusable, so a keyboard can scroll a long schema. */}
      <pre tabIndex={0} aria-label={`${id} schema`} className="max-h-[32rem] overflow-auto rounded-sm border border-line bg-surface p-sm font-mono text-xs">{sdl.trim()}</pre>
    </section>
  );
}

export default async function Graph() {
  if (!(await whoami())) redirect('/sign-in');
  const out = await registry<{ subgraphs: Subgraph[]; publicSdl?: string; errors: string[] }>('/graph');
  const subgraphs = out.data.subgraphs ?? [];
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-2xl">The graph</h1>
      <p className="text-muted">Each team&rsquo;s schema, as it was published, in GraphQL. A type that two teams write, such as Vehicle, is joined into one; a field marked @external comes from the other team.</p>
      {out.data.errors?.length ? <ul role="alert" className="rounded-sm border-l-4 border-danger bg-danger-tint p-md">{out.data.errors.map((e) => <li key={e}>{e}</li>)}</ul> : null}
      <ul className="flex flex-wrap gap-sm">
        {subgraphs.map((s) => <li key={s.name}><a href={`#${s.name}`} className="rounded-full bg-blush px-md py-1 text-sm"><strong>{s.name}</strong> v{s.version}</a></li>)}
        {out.data.publicSdl ? <li><a href="#public" className="rounded-full bg-blush px-md py-1 text-sm"><strong>What apps can ask</strong></a></li> : null}
      </ul>
      {subgraphs.map((s) => <Schema key={s.name} id={s.name} title={<>{s.name} <span className="text-sm text-muted">v{s.version}</span></>} note={s.url} sdl={s.sdl} />)}
      {out.data.publicSdl ? <Schema id="public" title="What apps can ask" note="The joined graph, without the notes that say how the teams’ types are joined." sdl={out.data.publicSdl} /> : null}
    </div>
  );
}
