import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { ScreenFile } from '@garage/screen-schema';
import { diffLayouts, diffLines } from '../../../../src/diff';
import { registry, token, whoami } from '../../../../src/server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Compare' };

interface Detail { meta: { liveVersion: number }; versions: { version: number; file: ScreenFile; hash: string }[] }
const pretty = (file: unknown) => JSON.stringify(file, null, 2);

/** The live version of a screen in another environment (STUDIO_COMPARE_URL), if one is set and answers. */
async function elsewhere(key: string): Promise<{ label: string; file: ScreenFile } | { problem: string }> {
  const base = process.env.STUDIO_COMPARE_URL;
  if (!base) return { problem: 'No other environment is set up here (STUDIO_COMPARE_URL).' };
  const response = await fetch(`${base.replace(/\/+$/, '')}/registry/screens/${encodeURIComponent(key)}`, { headers: { authorization: `Bearer ${(await token()) ?? ''}` }, cache: 'no-store', signal: AbortSignal.timeout(8000) }).catch(() => undefined);
  if (!response) return { problem: `The other environment did not answer (${base}).` };
  if (response.status === 404) return { problem: 'The other environment does not have this screen yet.' };
  if (!response.ok) return { problem: `The other environment answered ${response.status}.` };
  const detail = (await response.json()) as Detail;
  const live = detail.versions.find((v) => v.version === detail.meta.liveVersion);
  return live ? { label: 'the other environment', file: live.file } : { problem: 'Nothing is live for this screen in the other environment.' };
}

/** What differs between the live version here and another: one of its own versions, or the same screen in another environment. */
export default async function Compare({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  if (!(await whoami())) redirect('/sign-in');
  const key = decodeURIComponent((await params).key);
  const query = await searchParams;
  const here = await registry<Detail>(`/screens/${encodeURIComponent(key)}`);
  if (here.status === 404) notFound();
  if (!here.ok) return <p role="alert" className="rounded-sm border-l-4 border-danger bg-danger-tint p-md">The registry did not answer.</p>;
  const live = here.data.versions.find((v) => v.version === here.data.meta.liveVersion);
  const versionAsked = Number(query.version);
  const other = Number.isInteger(versionAsked) && versionAsked > 0
    ? (() => { const v = here.data.versions.find((x) => x.version === versionAsked); return v ? { label: `version ${v.version}`, file: v.file } : { problem: `There is no version ${versionAsked}.` }; })()
    : await elsewhere(key);
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-2xl">Compare {key}</h1>
      <p className="text-muted"><Link href={`/screens/${encodeURIComponent(key)}`} className="underline">Back to the screen</Link>. Left is what is live here{live ? ` (version ${live.version})` : ''}.</p>
      {!live ? <p>Nothing is live here for this screen.</p> : 'problem' in other ? <p role="status" className="rounded-sm border-l-4 border-warning bg-warning-tint p-md">{other.problem}</p> : (
        <>
          <h2 className="font-display text-lg">Against {other.label}</h2>
          {(() => {
            const changes = diffLayouts(live.file.layout, other.file.layout);
            return changes.length === 0 ? <p>The layouts are the same{live.file.title === other.file.title ? '' : ', but the titles differ'}.</p> : (
              <ul className="list-disc pl-lg">{changes.map((c) => <li key={c.id}><strong>{c.id}</strong> ({c.type}) {c.change}{c.props?.length ? `: ${c.props.join(', ')}` : ''}</li>)}</ul>
            );
          })()}
          <pre className="max-h-[32rem] overflow-auto rounded-sm border border-line bg-surface p-sm text-xs" aria-label="Line by line">
            {diffLines(pretty(live.file), pretty(other.file)).map((l, i) => <div key={i} className={l.kind === 'add' ? 'bg-success-tint' : l.kind === 'del' ? 'bg-danger-tint' : ''}>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}</div>)}
          </pre>
        </>
      )}
    </div>
  );
}
