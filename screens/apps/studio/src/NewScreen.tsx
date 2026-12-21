'use client';
import { useState } from 'react';

export function NewScreen({ modules }: { modules: string[] }) {
  const [module, setModule] = useState(modules[0] ?? '');
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [label, setLabel] = useState('');
  const [status, setStatus] = useState('');
  const id = `${module}.${name}`;
  const create = async () => {
    setStatus('Opening a pull request…');
    const file = {
      id, title, ...(label && { nav: { label } }),
      layout: { root: 'page', elements: { page: { type: 'Stack', props: { gap: 'md' }, children: ['head'] }, head: { type: 'Heading', props: { text: title } } } },
    };
    const r = await fetch('/api/pull-request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ file, note: 'New screen from the studio' }) });
    const body = (await r.json()) as { message?: string; problems?: string[]; url?: string; branch?: string };
    if (!r.ok) return void setStatus(`No pull request: ${[body.message, ...(body.problems ?? [])].join(' · ')}`);
    setStatus(`Opened a pull request: ${body.url} (branch ${body.branch}). The screen appears here once it is merged and released.`);
  };
  if (modules.length === 0) return <p className="rounded-sm border-l-4 border-warning bg-warning-tint p-md">You can create screens for your own team's module once it has published its module file.</p>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); void create(); }} className="flex max-w-xl flex-col gap-md">
      <h1 className="font-display text-2xl">New screen</h1>
      <p className="text-muted">It starts as a pull request with a heading. Add data and components in the repository (or open it here once it is merged), and it is released when the pull request is merged.</p>
      <label className="flex flex-col font-semibold">Module<select value={module} onChange={(e) => setModule(e.target.value)} className="min-h-11 rounded-sm border border-muted px-2 font-normal">{modules.map((m) => <option key={m}>{m}</option>)}</select></label>
      <label className="flex flex-col font-semibold">Name<input required pattern="[a-z][a-z0-9-]*" placeholder="history" value={name} onChange={(e) => setName(e.target.value)} className="min-h-11 rounded-sm border border-muted px-2 font-normal" /><span className="text-sm font-normal text-muted">Lowercase letters, numbers and hyphens. The screen will be {id}.</span></label>
      <label className="flex flex-col font-semibold">Title<input required placeholder="Service history" value={title} onChange={(e) => setTitle(e.target.value)} className="min-h-11 rounded-sm border border-muted px-2 font-normal" /></label>
      <label className="flex flex-col font-semibold">Menu entry (optional)<input placeholder="Leave empty to keep it out of the menu" value={label} onChange={(e) => setLabel(e.target.value)} className="min-h-11 rounded-sm border border-muted px-2 font-normal" /></label>
      <div className="flex items-center gap-md"><button className="min-h-11 rounded-full bg-accent px-lg font-semibold text-on-accent">Open a pull request</button><span role="status" className="text-sm text-muted">{status}</span></div>
    </form>
  );
}
