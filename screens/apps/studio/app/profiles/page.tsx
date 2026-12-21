import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { registry, whoami } from '../../src/server';
import { ProfileEditor } from '../../src/ProfileEditor';

export const metadata: Metadata = { title: 'Profiles' };
export const dynamic = 'force-dynamic';

export default async function Profiles() {
  const who = await whoami();
  if (!who) redirect('/sign-in');
  const out = await registry<{ id: string; version: number; app: string; start: string; modules: unknown[] }[]>('/profiles');
  const modules = await registry<{ id: string }[]>('/modules');
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-2xl">App profiles</h1>
      <p className="text-muted">A profile says which modules an app shows, to whom. It decides what an app shows, not what a person may do. Only the platform team changes profiles.</p>
      {(Array.isArray(out.data) ? out.data : []).map((p) => <ProfileEditor key={p.id} profile={{ app: p.app, start: p.start, modules: p.modules as never }} version={p.version} canEdit={who.ns === '*'} knownModules={(Array.isArray(modules.data) ? modules.data : []).map((m) => m.id)} />)}
    </div>
  );
}
