'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEnv } from '../env.js';
import type { P } from '../shared.js';

export function Link({ props }: P) {
  const env = useEnv();
  const params = Object.fromEntries(Object.entries(props.params ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));
  return (
    <a href={env.hrefFor(props.screen, params)} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); env.navigate(props.screen, params); }} className="inline-flex min-h-11 items-center font-semibold text-accent underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus">
      {props.label}
    </a>
  );
}
