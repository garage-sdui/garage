'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEnv } from '../env.js';
import type { P } from '../shared.js';

export function Pager({ props }: P) {
  const env = useEnv();
  const next = props.next;
  if (!next) return null;
  const to = { ...env.params, [props.param ?? 'after']: String(next) };
  return <div><button type="button" aria-disabled={env.pending} onClick={() => !env.pending && env.setParams(to)} className="min-h-11 rounded-full border border-accent px-lg font-semibold text-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus">Next page</button></div>;
}
