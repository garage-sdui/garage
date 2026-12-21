import Link from 'next/link';
import { redirect } from 'next/navigation';
import { registry, whoami } from '../src/server';

export const dynamic = 'force-dynamic';

interface Row { key: string; liveVersion: number; latestVersion: number; rolling?: { percent: number; version: number }; title?: string; owner?: string; minRenderer?: string; updatedBy: string; updatedAt: string }

export default async function Screens({ searchParams }: { searchParams: Promise<{ module?: string }> }) {
  if (!(await whoami())) redirect('/sign-in');
  const out = await registry<Row[]>('/screens');
  if (out.status === 401) redirect('/sign-in');
  const rows = Array.isArray(out.data) ? out.data : [];
  const module = (await searchParams).module;
  const modules = [...new Set(rows.map((r) => r.key.split('.')[0]!))].sort();
  const shown = rows.filter((r) => !module || r.key.startsWith(`${module}.`));
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-2xl">Screens</h1>
      <nav aria-label="Modules" className="flex flex-wrap gap-sm">
        <Link href="/" className={`min-h-11 rounded-full border px-md py-2 ${!module ? 'bg-accent text-on-accent' : 'border-line bg-surface'}`}>All</Link>
        {modules.map((m) => <Link key={m} href={`/?module=${m}`} className={`min-h-11 rounded-full border px-md py-2 ${module === m ? 'bg-accent text-on-accent' : 'border-line bg-surface'}`}>{m}</Link>)}
      </nav>
      {!out.ok ? <p role="alert" className="rounded-sm border-l-4 border-danger bg-danger-tint p-md">The registry did not answer. Try again in a moment.</p> : null}
      <div className="overflow-x-auto"><table className="w-full border-collapse text-sm">
        <thead className="bg-blush text-left"><tr>{['Screen', 'Title', 'Live', 'Rolling out', 'Newest', 'Needs app', 'Last change'].map((h) => <th key={h} scope="col" className="px-sm py-2">{h}</th>)}</tr></thead>
        <tbody>{shown.map((r) => (
          <tr key={r.key} className="border-b border-line">
            <td className="px-sm py-2"><Link href={`/screens/${encodeURIComponent(r.key)}`} className="font-semibold text-accent underline">{r.key}</Link>{r.key.includes('~') ? <span className="ml-1 text-muted">variant</span> : null}</td>
            <td className="px-sm">{r.title}</td>
            <td className="px-sm">{r.liveVersion ? `v${r.liveVersion}` : <span className="text-warning">Not live</span>}</td>
            <td className="px-sm">{r.rolling ? `v${r.rolling.version}, ${r.rolling.percent}%` : '—'}</td>
            <td className="px-sm">v{r.latestVersion}{r.latestVersion > r.liveVersion && r.liveVersion > 0 ? ' (draft)' : ''}</td>
            <td className="px-sm">{r.minRenderer}</td>
            <td className="px-sm">{r.updatedBy}</td>
          </tr>))}</tbody></table></div>
      {rows.length === 0 && out.ok ? <p className="text-muted">No screens yet. Teams publish them with <code>garage publish</code>.</p> : null}
    </div>
  );
}
