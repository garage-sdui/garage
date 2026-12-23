import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { directPublish } from '../../src/settings';
import { registry, whoami } from '../../src/server';
import { NewScreen } from '../../src/NewScreen';

export const metadata: Metadata = { title: 'New screen' };
export const dynamic = 'force-dynamic';

export default async function New() {
  const who = await whoami();
  if (!who) redirect('/sign-in');
  const modules = await registry<{ id: string }[]>('/modules');
  const mine = (Array.isArray(modules.data) ? modules.data : []).filter((m) => who.ns === '*' || who.ns.split(',').includes(m.id));
  return <NewScreen modules={mine.map((m) => m.id)} direct={directPublish()} />;
}
