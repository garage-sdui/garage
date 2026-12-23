'use client';
import { ScreenView } from '@garage/components-web';
import type { AppActions, ScreenAnswer } from '@garage/renderer';
import { finishLayout, type Layout } from '@garage/screen-schema';

const noop: AppActions = { navigate: () => undefined, setParams: () => undefined, refresh: () => undefined, toast: () => undefined, submit: async () => undefined, lookup: async () => ({ near: [{ id: '1', label: 'First place', lat: 30.27, lng: -97.74, miles: 0.4 }, { id: '2', label: 'Second place', lat: 30.28, lng: -97.75, miles: 1.2 }] }) };
const sample = { items: [{ id: '1', name: 'First', count: 3, status: 'active' }, { id: '2', name: 'Second', count: 5, status: 'done' }], page: { next: '2' } };

/** What goes inside a component that holds others, for its example. */
const inside = (type: string): Layout['elements'] => (type === 'Steps'
  ? { t: { type: 'Step', props: { title: 'What is it called?', name: 'Name' }, children: ['n'] }, n: { type: 'TextField', props: { name: 'name', label: 'Name', value: { $bindState: '/form/name' }, required: 'Give it a name.' } }, u: { type: 'Step', props: { title: 'Is this right?', name: 'Check' }, children: ['r'] }, r: { type: 'Review', props: { fields: [{ name: 'name' }] } } }
  : { t: { type: 'Text', props: { text: 'Inside' } } });

/** An example filled in as the screen service would, with sample data. */
const example = (id: string, layout: Layout): ScreenAnswer => ({ id, version: 1, params: {}, layout: finishLayout(layout, { data: sample, params: {}, me: {}, problems: [], locale: 'en-US', timeZone: 'UTC' }).layout });

export function Gallery({ core, team }: { core: { type: string; description: string; since: string; example: Record<string, unknown>; container: boolean; fallback: unknown }[]; team: { id: string; type: string; description: string; since: string; module: string; props?: { properties?: Record<string, unknown>; required?: string[] }; example?: Record<string, unknown>; fallback?: { type: string; props: Record<string, unknown> } }[] }) {
  return (
    <div className="flex flex-col gap-lg">
      <h1 className="font-display text-2xl">Components</h1>
      <p className="text-muted">Everything a screen can use. A component says which app version first draws it, and what an older app draws instead.</p>
      {core.map((c) => {
        const screen = example('gallery.sample', { root: 'x', elements: { x: { type: c.type, props: c.example, ...(c.container ? { children: c.type === 'Steps' ? ['t', 'u'] : ['t'] } : {}) }, ...(c.container ? inside(c.type) : {}) } });
        return (
          <section key={c.type} id={c.type} className="rounded-sm border border-line bg-surface p-md">
            <h2 className="font-display text-lg">{c.type} <span className="text-sm text-muted">since app {c.since}</span></h2>
            <p className="text-sm text-muted">{c.description}</p>
            <div className="my-sm rounded-sm border border-dashed border-line bg-paper p-md"><ScreenView screen={screen} app={noop} hrefFor={(s) => `/${s}`} /></div>
            <details><summary className="cursor-pointer text-sm font-semibold">Example props</summary><pre className="overflow-auto text-xs">{JSON.stringify(c.example, null, 2)}</pre></details>
            {c.fallback ? <p className="text-sm">Older apps draw: <code>{JSON.stringify(c.fallback)}</code></p> : null}
          </section>
        );
      })}
      {team.length > 0 ? (
        <section aria-label="Team components">
          <h2 className="font-display text-lg">Team components</h2>
          <p className="text-sm text-muted">Each team writes its own in the web and phone apps, from a contract in the sdk. The Studio holds no team's code, so an app without one draws the fallback shown here.</p>
          {team.map((t) => (
            <section key={t.id} id={t.id} className="mt-sm rounded-sm border border-line bg-surface p-md">
              <h3 className="font-display text-base">{t.type} <span className="text-sm text-muted">from {t.module}, since app {t.since}</span></h3>
              <p className="text-sm text-muted">{t.description}</p>
              <p className="text-sm">Props: {Object.keys(t.props?.properties ?? {}).map((p) => `${p}${t.props?.required?.includes(p) ? ' (required)' : ''}`).join(', ') || 'none'}</p>
              {t.fallback ? <div className="my-sm rounded-sm border border-dashed border-line bg-paper p-md"><p className="mb-1 text-xs text-muted">An app without it draws:</p><ScreenView screen={example('gallery.fallback', { root: 'x', elements: { x: { type: t.fallback.type, props: t.fallback.props } } })} app={noop} hrefFor={(s) => `/${s}`} /></div> : null}
              {t.example ? <details><summary className="cursor-pointer text-sm font-semibold">Example props</summary><pre className="overflow-auto text-xs">{JSON.stringify(t.example, null, 2)}</pre></details> : null}
            </section>
          ))}
        </section>
      ) : null}
    </div>
  );
}
