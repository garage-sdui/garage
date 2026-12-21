'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEnv } from '../env.js';
import { Bar, open, RowLink, rowsOf, show, Unavailable, type P } from '../shared.js';
import { Badge } from './Badge.js';

export function DataList({ props, unavailable }: P) {
  const env = useEnv();
  const rows = rowsOf(props.rows);
  return (
    <section className="min-w-0 rounded-sm border border-line bg-surface p-md" aria-busy={env.waiting}>
      {props.title ? <h3 className="mb-sm font-display text-lg">{props.title}</h3> : null}
      {env.waiting ? <div className="flex flex-col gap-sm"><Bar /><Bar w="w-3/4" /></div> : unavailable.rows ? <Unavailable reason={unavailable.rows} /> : rows.length === 0 ? <p className="text-muted">{props.empty ?? 'Nothing here.'}</p> : (
        <ul className="divide-y divide-line">
          {rows.map((row, i) => (
            <li key={String(row.id ?? i)} className="flex flex-wrap items-baseline justify-between gap-sm rounded-sm px-1 py-2 transition-colors hover:bg-blush">
              <span><RowLink target={open(env, props.open, row)}>{String(row[props.primary] ?? '—')}</RowLink></span>
              <span className="flex items-center gap-sm text-sm text-muted">
                {props.secondary ? show(row[props.secondary.field], props.secondary.format, env) : null}
                {props.badge ? <Badge props={{ text: row[props.badge] }} unavailable={{}} /> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
