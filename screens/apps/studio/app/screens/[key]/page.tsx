import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Editor, type Initial } from '../../../src/Editor';
import { directPublish } from '../../../src/settings';
import { identityUrl, registry, whoami } from '../../../src/server';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  return { title: decodeURIComponent((await params).key) };
}

export default async function ScreenPage({ params }: { params: Promise<{ key: string }> }) {
  const who = await whoami();
  if (!who) redirect('/sign-in');
  const key = decodeURIComponent((await params).key);
  const out = await registry<Initial & { message?: string }>(`/screens/${encodeURIComponent(key)}`);
  if (out.status === 404) notFound();
  if (!out.ok) return <p role="alert" className="rounded-sm border-l-4 border-danger bg-danger-tint p-md">{out.data.message ?? 'The registry did not answer.'}</p>;
  const canPublish = who.permissions.includes('studio:publish') && (who.ns === '*' || who.ns.split(',').includes(key.split('.')[0]!));
  // The people to preview as: everyone who is not on staff, from the sign-in service.
  const all = (await fetch(`${identityUrl()}/people`, { cache: 'no-store' }).then((r) => r.json()).catch(() => [])) as { id: string; name: string; business: string; role: string; ns: string }[];
  const people = all.filter((p) => !p.ns).map((p) => [p.id, `${p.name}, ${p.business} ${p.role}`] as const);
  return <Editor initial={out.data} canPublish={canPublish} direct={directPublish()} people={people} />;
}
