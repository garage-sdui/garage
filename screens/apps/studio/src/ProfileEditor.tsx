'use client';
import { useState } from 'react';

interface Entry { id: string; enabled: boolean; tenants?: string[]; flag?: string }
interface Profile { app: string; start: string; modules: Entry[] }

export function ProfileEditor({ profile, version, canEdit, knownModules }: { profile: Profile; version: number; canEdit: boolean; knownModules: string[] }) {
  const [p, setP] = useState(profile);
  const [status, setStatus] = useState('');
  const set = (i: number, patch: Partial<Entry>) => setP({ ...p, modules: p.modules.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const save = async () => {
    setStatus('Saving…');
    const r = await fetch(`/api/registry/profiles/${p.app}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profile: p }) });
    const body = (await r.json()) as { message?: string; problems?: string[]; version?: number };
    setStatus(r.ok ? `Saved as version ${body.version}. Apps see it on their next request.` : `Not saved: ${[body.message, ...(body.problems ?? [])].join(' · ')}`);
  };
  return (
    <section className="rounded-sm border border-line bg-surface p-md" aria-label={p.app}>
      <h2 className="font-display text-lg">{p.app} <span className="text-sm text-muted">version {version}</span></h2>
      <p className="text-sm text-muted">Starts on {p.start}</p>
      <ul className="mt-sm flex flex-col gap-sm">
        {p.modules.map((m, i) => (
          <li key={m.id} className="flex flex-wrap items-center gap-md">
            <label className="flex min-h-11 items-center gap-sm font-semibold"><input type="checkbox" className="size-5" checked={m.enabled} disabled={!canEdit} onChange={(e) => set(i, { enabled: e.target.checked })} />{m.id}{knownModules.includes(m.id) ? '' : ' (not published)'}</label>
            <label className="flex items-center gap-1 text-sm">Businesses <input aria-label={`Businesses for ${m.id}`} className="min-h-11 w-44 rounded-sm border border-muted px-2" disabled={!canEdit} placeholder="all" value={(m.tenants ?? []).join(',')} onChange={(e) => set(i, { tenants: e.target.value ? e.target.value.split(',').map((s) => s.trim()).filter(Boolean) : undefined })} /></label>
            <label className="flex items-center gap-1 text-sm">Flag <input aria-label={`Flag for ${m.id}`} className="min-h-11 w-48 rounded-sm border border-muted px-2" disabled={!canEdit} placeholder="none" value={m.flag ?? ''} onChange={(e) => set(i, { flag: e.target.value || undefined })} /></label>
          </li>
        ))}
      </ul>
      {canEdit ? <div className="mt-md flex items-center gap-md"><button type="button" onClick={save} className="min-h-11 rounded-full bg-accent px-lg font-semibold text-on-accent">Save profile</button><span role="status" className="text-sm text-muted">{status}</span></div> : null}
    </section>
  );
}
