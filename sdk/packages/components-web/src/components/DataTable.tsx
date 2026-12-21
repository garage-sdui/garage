'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEnv } from '../env.js';
import { Badge } from './Badge.js';
import { Bar, open, RowLink, rowsOf, show, Unavailable, type P } from '../shared.js';

export function DataTable({ props, unavailable }: P) {
  const env = useEnv();
  const rows = rowsOf(props.rows);
  const cols: { field: string; label: string; format?: any }[] = props.columns;
  const cell = (row: Record<string, any>, c: (typeof cols)[number], first: boolean) => {
    // A status column is drawn as a badge, so what needs attention stands out.
    if (c.field === 'status' && !first) return <Badge props={{ text: row[c.field] }} unavailable={{}} />;
    const text = String(show(row[c.field], c.format, env)).replace('_', ' ');
    return first ? <RowLink target={open(env, props.open, row)}>{text}</RowLink> : text;
  };
  return (
    <section className="min-w-0" aria-busy={env.waiting}>
      {props.title ? <h3 className="mb-sm font-display text-lg">{props.title}</h3> : null}
      {env.waiting ? <div className="flex flex-col gap-sm rounded-sm border border-line bg-surface p-md"><Bar /><Bar /><Bar w="w-2/3" /></div> : unavailable.rows ? <Unavailable reason={unavailable.rows} /> : rows.length === 0 ? <p className="text-muted">{props.empty ?? 'Nothing here.'}</p> : (
        <>
          <table className="hidden w-full border-collapse overflow-hidden rounded-sm border border-line bg-surface md:table">
            <thead className="bg-blush text-left text-sm"><tr>{cols.map((c) => <th key={c.field} scope="col" className="px-md py-2 font-semibold">{c.label}</th>)}</tr></thead>
            <tbody>{rows.map((row, i) => <tr key={String(row.id ?? i)} className="border-t border-line transition-colors hover:bg-blush">{cols.map((c, ci) => <td key={c.field} className="px-md py-2">{cell(row, c, ci === 0)}</td>)}</tr>)}</tbody>
          </table>
          <ul className="flex flex-col gap-sm md:hidden">
            {rows.map((row, i) => (
              <li key={String(row.id ?? i)} className="rounded-sm border border-line bg-surface p-md">
                {cols.map((c, ci) => <p key={c.field} className={ci === 0 ? 'font-semibold' : 'text-sm text-muted'}>{ci === 0 ? null : `${c.label}: `}{cell(row, c, ci === 0)}</p>)}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
