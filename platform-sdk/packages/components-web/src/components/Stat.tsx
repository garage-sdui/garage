'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEnv } from '../env.js';
import { Bar, show, Unavailable, type P } from '../shared.js';

export function Stat({ props, unavailable }: P) {
  const env = useEnv();
  return (
    <div className="min-w-0 rounded-sm border border-line bg-surface p-md shadow-sm transition-shadow hover:shadow-md">
      <p className="text-sm text-muted">{props.label}</p>
      <div className="mt-1 font-display text-xl leading-tight">
        {env.waiting ? <Bar w="w-24" /> : unavailable.value ? <Unavailable reason={unavailable.value} /> : String(show(props.value, props.format, env)).replace('_', ' ')}
      </div>
      {props.detail && !env.waiting ? <p className="text-sm text-muted">{props.detail}</p> : null}
    </div>
  );
}
