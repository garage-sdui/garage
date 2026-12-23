'use client';
import { ScreenView } from '@garage/components-web';
import type { AppActions, ScreenAnswer } from '@garage/renderer';
import { components, RENDERER_VERSION, SUPPORTED_RENDERERS, type CoreType, type ScreenFile, paramHint } from '@garage/screen-schema';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { diffLines } from './diff';
import { addElement, moveElement, outline, propFields, removeElement, setProp } from './edit';

export interface VersionRow { version: number; status: string; hash: string; minRenderer: string; createdBy: string; createdAt: string; note: string; previous?: number; file: ScreenFile }
export interface MetaRow { key: string; liveVersion: number; latestVersion: number; rolling?: { version: number; percent: number; flag?: string; tenants?: string[] }; updatedBy: string }
export interface AuditRow { at: string; by: string; action: string; version: number; note: string }
export interface Initial { meta: MetaRow; versions: VersionRow[]; audit: AuditRow[] }

const pretty = (v: unknown) => JSON.stringify(v, null, 2);
const hrefFor = (s: string, p: Record<string, string>) => `/${s.replace('.', '/')}${Object.keys(p).length ? `?${new URLSearchParams(p)}` : ''}`;

async function api<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; data: T & { message?: string; problems?: string[] } }> {
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  return { ok: r.ok, data: (await r.json().catch(() => ({}))) as never };
}

const btn = 'min-h-11 rounded-full px-md py-1 font-semibold disabled:opacity-50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus';
const primary = `${btn} bg-accent text-on-accent`;
const secondary = `${btn} border border-accent bg-surface text-accent`;

export function Editor({ initial, canPublish, direct, people }: { initial: Initial; canPublish: boolean; direct: boolean; people: readonly (readonly [string, string])[] }) {
  const PEOPLE = people;
  const key = initial.meta.key;
  const [data, setData] = useState(initial);
  // What people see now. After a rollback that is not the newest version, and an edit must not bring the newest back.
  const start = initial.versions.find((v) => v.version === initial.meta.liveVersion) ?? initial.versions[0];
  const [open, setOpen] = useState(start?.version ?? 1);
  const [text, setText] = useState(() => pretty(start?.file ?? {}));
  const [base, setBase] = useState(initial.meta.latestVersion);
  const [tab, setTab] = useState<'outline' | 'json' | 'data'>('outline');
  const [selected, setSelected] = useState<string | undefined>();
  const [adding, setAdding] = useState<CoreType>('Text');
  const [note, setNote] = useState('');
  const [percent, setPercent] = useState(100);
  const [flag, setFlag] = useState('');
  const [tenants, setTenants] = useState('');
  const [status, setStatus] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [person, setPerson] = useState<string>(people[0]?.[0] ?? '');
  const [renderer, setRenderer] = useState(RENDERER_VERSION);
  const [params, setParams] = useState('');
  const [preview, setPreview] = useState<(ScreenAnswer & { info?: Record<string, unknown> }) | { error: string } | undefined>();
  const [compare, setCompare] = useState<'none' | number>('none');
  const [showLog, setShowLog] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Closing the tab or leaving the site with text that is not saved asks first.
  useEffect(() => {
    if (!dirty) return undefined;
    const ask = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  const parsed = useMemo<{ file?: ScreenFile; error?: string }>(() => { try { return { file: JSON.parse(text) as ScreenFile }; } catch (e) { return { error: (e as Error).message }; } }, [text]);
  // What a person types in the Params box, taken from the screen's own declaration, such as id=v1.
  const declaredParams = parsed.file?.params;
  const exampleParams = useMemo(() => paramHint(declaredParams), [declaredParams]);
  const paramHelp = Object.keys(parsed.file?.params ?? {}).length === 0 ? 'This page takes no params.' : `Needs ${Object.entries(parsed.file?.params ?? {}).filter(([, d]) => (d as { required?: boolean }).required).map(([n]) => n).join(', ') || 'nothing'}. Join several with &.`;
  const { meta, versions, audit } = data;
  const current = versions.find((v) => v.version === open);
  const edit = (next: ScreenFile) => { setText(pretty(next)); setDirty(true); };

  // Checks as you type: the same checks the registry makes, against the live graph.
  useEffect(() => {
    if (!parsed.file) return void setProblems([`The JSON is not valid: ${parsed.error}`]);
    const t = setTimeout(async () => { const r = await api<{ problems: string[] }>('/api/registry/check', 'POST', { file: parsed.file }); setProblems(r.data.problems ?? (r.data.message ? [r.data.message] : [])); }, 350);
    return () => clearTimeout(t);
  }, [parsed]);

  // The preview: the screen as a chosen person would get it, with real data. Nothing is saved.
  const turn = useRef(0);
  useEffect(() => {
    if (!parsed.file) return;
    const mine = ++turn.current;
    const t = setTimeout(async () => {
      const qp = Object.fromEntries(new URLSearchParams(params));
      const r = await api<ScreenAnswer>('/api/preview', 'POST', { file: parsed.file, person, params: qp, rendererVersion: renderer });
      if (mine !== turn.current) return;
      setPreview(r.ok ? (r.data as never) : { error: [r.data.message, ...(r.data.problems ?? [])].filter(Boolean).join(' · ') || 'Could not preview.' });
    }, 600);
    return () => clearTimeout(t);
  }, [parsed, person, renderer, params]);

  const reload = useCallback(async (focus?: number) => {
    const r = await api<Initial>(`/api/registry/screens/${encodeURIComponent(key)}`);
    if (r.ok) setData(r.data as Initial);
    else setStatus(`The list of versions could not be loaded: ${(r.data as { message?: string }).message ?? 'try again'}.`);
    if (focus !== undefined) setOpen(focus);
    return r.ok ? (r.data as Initial) : undefined;
  }, [key]);

  const confirmLeave = () => !dirty || confirm('You have changes that are not saved. Open another version anyway?');
  const openVersion = (v: VersionRow) => { if (!confirmLeave()) return; setOpen(v.version); setText(pretty(v.file)); setDirty(false); setSelected(undefined); setStatus(`Opened version ${v.version}.`); };

  const act = async (label: string, path: string, method: string, body?: unknown) => {
    setStatus(`${label}…`);
    const r = await api(`/api/registry/${path}`, method, body);
    if (!r.ok) return void setStatus(`${label} did not work: ${[r.data.message, ...(r.data.problems ?? [])].filter(Boolean).join(' · ')}`);
    const fresh = await reload();
    if (fresh) setBase(fresh.meta.latestVersion);
    setStatus(`${label}: done.`);
  };

  const reach = () => ({ percent, ...(flag && { flag }), ...(tenants && { tenants: tenants.split(',').map((s) => s.trim()).filter(Boolean) }), note });

  /** Publishes what is in the editor as the next version. */
  const publishEdit = async () => {
    if (!parsed.file) return;
    setStatus('Publishing your edit…');
    const r = await api<{ version: number }>(`/api/registry/screens/${encodeURIComponent(key)}/edits`, 'POST', { file: parsed.file, baseVersion: base, ...reach() });
    if (!r.ok) return void setStatus(`Your edit was not published: ${[r.data.message, ...(r.data.problems ?? [])].filter(Boolean).join(' · ')}`);
    const { version } = r.data as { version: number };
    setDirty(false);
    setNote('');
    setBase(version);
    await reload(version);
    setStatus(percent < 100 ? `Version ${version} is rolling out to ${percent}%.` : `Version ${version} is live.`);
  };

  /** A change is a pull request on the team's repository; a merge releases it. Nothing is stored here. */
  const openPr = async () => {
    if (!parsed.file) return;
    setStatus('Opening a pull request…');
    const r = await api<{ url: string; branch: string }>('/api/pull-request', 'POST', { file: parsed.file, note });
    if (!r.ok) return void setStatus(`No pull request: ${[r.data.message, ...(r.data.problems ?? [])].filter(Boolean).join(' · ')}`);
    setDirty(false);
    setNote('');
    setStatus(`Opened a pull request: ${(r.data as { url: string }).url} (branch ${(r.data as { branch: string }).branch}). Nobody sees the change until it is merged and released.`);
  };

  const noop: AppActions = useMemo(() => ({
    navigate: () => setStatus('Links do not open in the preview.'), setParams: () => setStatus('Buttons do not run in the preview.'), refresh: () => undefined,
    toast: (m) => setStatus(m), submit: async () => { setStatus('Actions do not run in the preview.'); return { ok: false, message: 'Actions do not run in the preview.', fieldProblems: [], refresh: false }; },
  }), []);

  const live = meta.liveVersion;
  const rows = parsed.file ? outline(parsed.file) : [];
  const sel = parsed.file && selected ? parsed.file.layout.elements[selected] : undefined;
  const flat = (v: unknown, path = '', depth = 0): [string, unknown][] => (v && typeof v === 'object' && depth < 4 ? Object.entries(v).flatMap(([k, x]) => flat(x, `${path}/${k}`, depth + 1)) : [[path, v]]);
  const dataPaths = preview && 'data' in preview && preview.data ? flat(preview.data).slice(0, 80) : [];
  const diff = useMemo(() => (compare === 'none' ? [] : diffLines(pretty(versions.find((v) => v.version === compare)?.file ?? {}), text)), [compare, versions, text]);

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-baseline justify-between gap-md">
        <div>
          <h1 className="font-display text-2xl">{key}</h1>
          <p className="text-muted">
            Live: {live ? `version ${live}` : 'nothing'}{meta.rolling ? ` · version ${meta.rolling.version} rolling out to ${meta.rolling.percent}%` : ''} · newest: version {meta.latestVersion} · last change by {meta.updatedBy}
          </p>
        </div>
        <button type="button" className={secondary} onClick={() => setShowLog((s) => !s)}>{showLog ? 'Hide change log' : 'Change log'}</button>
        <a href={`/screens/${encodeURIComponent(key)}/diff`} className={`${secondary} inline-flex items-center`}>Compare with another environment</a>
      </div>

      <p role="status" className="min-h-6 text-sm text-muted">{status}</p>

      <div className="grid gap-lg lg:grid-cols-2">
        <section aria-label="Editor" className="flex min-w-0 flex-col gap-md">
          <div role="tablist" className="flex gap-sm">
            {(['outline', 'json', 'data'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`${btn} ${tab === t ? 'bg-accent text-on-accent' : 'border border-line bg-surface'}`}>{t === 'outline' ? 'Outline' : t === 'json' ? 'JSON' : 'Data'}</button>)}
          </div>

          {tab === 'json' ? (
            <div>
              <label htmlFor="json" className="font-semibold">The screen, as JSON</label>
              <textarea id="json" aria-describedby="json-help" value={text} onChange={(e) => { setText(e.target.value); setDirty(true); }} spellCheck={false} className="mt-1 h-[28rem] w-full rounded-sm border border-muted bg-surface p-sm font-mono text-sm" />
              <p id="json-help" className="text-xs text-muted">The screen file, as it is stored. It is checked as you type; the problems are listed under the outline.</p>
              {parsed.error ? <p role="alert" className="text-sm font-semibold text-danger">Not valid JSON: {parsed.error}</p> : null}
            </div>
          ) : null}

          {tab === 'outline' && parsed.file ? (
            <div className="flex flex-col gap-md">
              <ul className="rounded-sm border border-line bg-surface">
                {rows.map((r) => (
                  <li key={r.id} className={`flex items-center gap-sm border-b border-line px-sm py-1 last:border-0 ${selected === r.id ? 'bg-blush' : ''}`} style={{ paddingLeft: `${0.5 + r.depth * 1.25}rem` }}>
                    <button type="button" className="min-h-11 flex-1 text-left" aria-pressed={selected === r.id} onClick={() => setSelected(r.id)}><strong>{r.type}</strong> <span className="text-muted">{r.id}</span></button>
                    {r.id !== parsed.file!.layout.root ? <>
                      <button type="button" aria-label={`Move ${r.id} up`} className="min-h-11 min-w-11" onClick={() => edit(moveElement(parsed.file!, r.id, -1))}>↑</button>
                      <button type="button" aria-label={`Move ${r.id} down`} className="min-h-11 min-w-11" onClick={() => edit(moveElement(parsed.file!, r.id, 1))}>↓</button>
                      <button type="button" aria-label={`Remove ${r.id}`} className="min-h-11 min-w-11 text-danger" onClick={() => { edit(removeElement(parsed.file!, r.id)); setSelected(undefined); }}>✕</button>
                    </> : null}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-end gap-sm">
                <div className="flex flex-col"><label htmlFor="add" className="text-sm font-semibold">Add a component</label>
                  <select id="add" value={adding} onChange={(e) => setAdding(e.target.value as CoreType)} className="min-h-11 rounded-sm border border-muted bg-surface px-2">
                    {(Object.keys(components) as CoreType[]).map((c) => <option key={c} value={c}>{c}: {components[c].description.slice(0, 50)}</option>)}
                  </select></div>
                <button type="button" className={primary} onClick={() => { const r = addElement(parsed.file!, adding, selected); edit(r.file); setSelected(r.id); }}>Add</button>
              </div>
              {sel && selected ? (
                <fieldset className="rounded-sm border border-line bg-surface p-md">
                  <legend className="px-1 font-semibold">{sel.type} · {selected}</legend>
                  <div className="flex flex-col gap-sm">
                    {propFields(sel.type).map((f) => {
                      const value = sel.props[f.name];
                      const isRef = typeof value === 'object' && value !== null && '$state' in (value as object);
                      const id = `p-${selected}-${f.name}`;
                      const set = (v: unknown) => edit(setProp(parsed.file!, selected, f.name, v));
                      return (
                        <div key={f.name} className="flex flex-col">
                          <label htmlFor={id} className="text-sm font-semibold">{f.name}{f.optional ? '' : ' *'}</label>
                          {f.kind === 'choice' ? <select id={id} value={String(value ?? '')} onChange={(e) => set(e.target.value || undefined)} className="min-h-11 rounded-sm border border-muted bg-surface px-2"><option value="">(none)</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select>
                            : f.kind === 'boolean' ? <input id={id} type="checkbox" checked={Boolean(value)} onChange={(e) => set(e.target.checked)} className="size-5" />
                            : f.kind === 'json' ? <p className="text-sm text-muted">Edit this one in the JSON tab.</p>
                            : <div className="flex gap-sm">
                                <input id={id} type={f.kind === 'number' ? 'number' : 'text'} value={isRef ? String((value as { $state: string }).$state) : String(value ?? '')} onChange={(e) => set(isRef ? { $state: e.target.value } : f.kind === 'number' ? (e.target.value === '' ? undefined : Number(e.target.value)) : e.target.value)} className="min-h-11 flex-1 rounded-sm border border-muted bg-surface px-2" />
                                <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={isRef} onChange={(e) => set(e.target.checked ? { $state: '/' } : '')} />Live data</label>
                              </div>}
                          {f.about ? <p className="text-xs text-muted">{f.about}</p> : null}
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              ) : <p className="text-sm text-muted">Pick an element to change its props.</p>}
            </div>
          ) : null}

          {tab === 'data' ? (
            <div>
              <p className="text-sm text-muted">Everything the screen's query returns for {PEOPLE.find((p) => p[0] === person)?.[1]}. Copy a path to bind a prop to it.</p>
              <ul className="mt-sm max-h-[26rem] overflow-auto rounded-sm border border-line bg-surface text-sm">
                {dataPaths.length === 0 ? <li className="p-sm text-muted">No data yet.</li> : dataPaths.map(([p, v]) => (
                  <li key={p} className="flex items-center justify-between gap-sm border-b border-line px-sm py-1 last:border-0"><code>{p}</code><span className="truncate text-muted">{String(v)}</span>
                    <button type="button" className="min-h-11 text-accent underline" onClick={() => navigator.clipboard?.writeText(JSON.stringify({ $state: p })).then(() => setStatus(`Copied { "$state": "${p}" }`))}>Copy</button></li>
                ))}
              </ul>
            </div>
          ) : null}

          <div aria-live="polite">
            {problems.length > 0 ? <ul className="rounded-sm border-l-4 border-danger bg-danger-tint p-md text-sm"><li className="font-semibold">Problems ({problems.length})</li>{problems.map((p) => <li key={p}>{p}</li>)}</ul> : <p className="text-sm font-semibold text-success">No problems. This passes the registry's checks.</p>}
          </div>
        </section>

        <section aria-label="Preview" className="flex min-w-0 flex-col gap-sm">
          <div className="flex flex-wrap items-end gap-sm">
            <div className="flex flex-col"><label htmlFor="person" className="text-sm font-semibold">Preview as</label>
              <select id="person" value={person} onChange={(e) => setPerson(e.target.value)} className="min-h-11 rounded-sm border border-muted bg-surface px-2">{PEOPLE.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></div>
            <div className="flex flex-col"><label htmlFor="renderer" className="text-sm font-semibold">App version</label>
              <select id="renderer" value={renderer} onChange={(e) => setRenderer(e.target.value)} className="min-h-11 rounded-sm border border-muted bg-surface px-2">{[...SUPPORTED_RENDERERS].reverse().map((r) => <option key={r} value={r}>{r}{r === RENDERER_VERSION ? ' (current)' : ' (older)'}</option>)}</select></div>
            <div className="flex flex-col"><label htmlFor="pp" className="text-sm font-semibold">Params</label>
              <input id="pp" value={params} onChange={(e) => setParams(e.target.value)} placeholder={exampleParams || 'none needed'} aria-describedby="pp-help" className="min-h-11 w-64 rounded-sm border border-muted bg-surface px-2" /><span id="pp-help" className="text-xs text-muted">{paramHelp}</span></div>
          </div>
          <div className="min-h-64 rounded-sm border border-line bg-paper p-md">
            {!preview ? <p className="text-muted">Loading the preview…</p> : 'error' in preview ? <p role="alert" className="text-danger">{preview.error}</p> : <ScreenView screen={preview} app={noop} hrefFor={hrefFor} />}
          </div>
        </section>
      </div>

      <section aria-label="Pull request and releases" className="rounded-sm border border-line bg-surface p-md">
        <h2 className="font-display text-lg">Change and release</h2>
        {!canPublish ? <p className="text-muted">You can look at this screen, but not change it.</p> : (
          <div className="mt-sm flex flex-col gap-md">
            <div className="flex flex-wrap items-end gap-sm">
              <div className="flex flex-col"><label htmlFor="note" className="text-sm font-semibold">Note (what changed, and why)</label><input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Shorter heading, a link to help" className="min-h-11 w-72 rounded-sm border border-muted px-2" /></div>
              {direct ? null : <button type="button" className={primary} disabled={!parsed.file || problems.length > 0} onClick={openPr}>Open a pull request</button>}
            </div>
            <div className="flex flex-wrap items-end gap-sm">
              <div className="flex flex-col"><label htmlFor="pct" className="text-sm font-semibold">Share of people, %</label><input id="pct" type="number" min={1} max={100} placeholder="1 to 100" value={percent} onChange={(e) => setPercent(Number(e.target.value))} className="min-h-11 w-24 rounded-sm border border-muted px-2" /></div>
              <div className="flex flex-col"><label htmlFor="fl" className="text-sm font-semibold">Only while flag is on</label><input id="fl" value={flag} onChange={(e) => setFlag(e.target.value)} placeholder="a flag from the module file" className="min-h-11 w-56 rounded-sm border border-muted px-2" /></div>
              <div className="flex flex-col"><label htmlFor="tn" className="text-sm font-semibold">Businesses</label><input id="tn" value={tenants} onChange={(e) => setTenants(e.target.value)} placeholder="* or northside,harbor" className="min-h-11 w-48 rounded-sm border border-muted px-2" /></div>
              {direct && dirty ? (
                <button type="button" className={primary} disabled={!parsed.file || problems.length > 0 || !Number.isInteger(percent) || percent < 1 || percent > 100} onClick={publishEdit}>
                  {percent < 100 ? `Roll out as v${base + 1} to ${percent}%` : `Publish as v${base + 1}`}
                </button>
              ) : <button type="button" className={primary} disabled={!current || current.status === 'retired' || !Number.isInteger(percent) || percent < 1 || percent > 100} onClick={() => act(open < live ? 'Rolling back' : percent < 100 ? 'Rolling out' : 'Publishing', `screens/${encodeURIComponent(key)}/publish`, 'POST', { version: open, ...reach() })}>
                {open < live ? `Roll back to v${open}` : percent < 100 ? `Roll out v${open} to ${percent}%` : `Publish v${open}`}
              </button>}
              {meta.rolling ? <button type="button" className={secondary} onClick={() => act('Stopping the rollout', `screens/${encodeURIComponent(key)}/stop-rollout`, 'POST', { note })}>Stop rollout</button> : null}
              <button type="button" className={secondary} disabled={!current || open === live} onClick={() => act('Retiring', `screens/${encodeURIComponent(key)}/retire`, 'POST', { version: open, note })}>Retire v{open}</button>
              <button type="button" className={secondary} disabled={!live} onClick={() => confirm('Take this screen down? Nobody will see it until a version is published again.') && act('Taking down', `screens/${encodeURIComponent(key)}/unpublish`, 'POST', { note })}>Take down</button>
              <button type="button" className={`${btn} border border-danger text-danger`} disabled={live !== 0} onClick={() => confirm('Delete this screen and all its versions for good?') && act('Deleting', `screens/${encodeURIComponent(key)}?note=${encodeURIComponent(note)}`, 'DELETE').then(() => (window.location.href = '/'))}>Delete screen</button>
            </div>
          </div>
        )}
      </section>

      <section aria-label="Versions">
        <h2 className="font-display text-lg">Versions</h2>
        <div className="overflow-x-auto"><table className="mt-sm w-full border-collapse text-sm">
          <thead className="bg-blush text-left"><tr>{['Version', 'Status', 'Needs app', 'By', 'Note', ''].map((h) => <th key={h} className="px-sm py-2">{h}</th>)}</tr></thead>
          <tbody>{versions.map((v) => (
            <tr key={v.version} className={`border-b border-line ${v.version === open ? 'bg-blush' : ''}`}>
              <td className="px-sm py-1">v{v.version}{v.version === live ? ' (live)' : ''}{meta.rolling?.version === v.version ? ` (${meta.rolling.percent}%)` : ''}</td>
              <td className="px-sm">{v.status}</td><td className="px-sm">{v.minRenderer}</td><td className="px-sm">{v.createdBy}</td><td className="px-sm">{v.note}</td>
              <td className="px-sm"><button type="button" className="min-h-11 text-accent underline" onClick={() => openVersion(v)}>Open v{v.version}</button> <button type="button" className="min-h-11 text-accent underline" onClick={() => setCompare(compare === v.version ? 'none' : v.version)}>{compare === v.version ? 'Hide compare' : 'Compare'}</button></td>
            </tr>))}</tbody></table></div>
        {compare !== 'none' ? (
          <pre aria-label={`Changes from version ${compare} to the editor`} className="mt-sm max-h-96 overflow-auto rounded-sm border border-line bg-surface p-sm text-xs">
            {diff.map((l, i) => <div key={i} className={l.kind === 'add' ? 'bg-success-tint' : l.kind === 'del' ? 'bg-danger-tint' : ''}>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}</div>)}
          </pre>
        ) : null}
      </section>

      {showLog ? (
        <section aria-label="Change log"><h2 className="font-display text-lg">Change log</h2>
          <ul className="mt-sm divide-y divide-line rounded-sm border border-line bg-surface text-sm">{audit.map((a, i) => <li key={i} className="px-sm py-1">{a.at.slice(0, 19).replace('T', ' ')} UTC · <strong>{a.by}</strong> · {a.action} v{a.version}{a.note ? ` · ${a.note}` : ''}</li>)}</ul>
        </section>
      ) : null}
    </div>
  );
}
