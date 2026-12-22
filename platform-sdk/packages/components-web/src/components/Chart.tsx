'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEnv } from '../env.js';
import { Bar, rowsOf, Unavailable, type P } from '../shared.js';

export function Chart({ props, unavailable }: P) {
  const env = useEnv();
  const rows = rowsOf(props.rows);
  const max = Math.max(1, ...rows.map((r) => Number(r[props.value]) || 0));
  return (
    <section className="rounded-sm border border-line bg-surface p-md" aria-busy={env.waiting}>
      {props.title ? <h3 className="mb-sm font-display text-lg">{props.title}</h3> : null}
      {env.waiting ? <Bar /> : unavailable.rows ? <Unavailable reason={unavailable.rows} /> : (
        <ul className="flex flex-col gap-2">
          {rows.map((r, i) => (
            <li key={i} className="grid grid-cols-[6rem_1fr_2rem] items-center gap-sm text-sm">
              <span className="truncate">{String(r[props.label])}</span>
              <span className="h-4 rounded-full bg-blush"><span className="block h-4 rounded-full bg-accent" style={{ width: `${((Number(r[props.value]) || 0) / max) * 100}%` }} /></span>
              <span className="text-right text-muted">{String(r[props.value])}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
