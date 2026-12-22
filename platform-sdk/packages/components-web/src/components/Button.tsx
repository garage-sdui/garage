'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEnv } from '../env.js';
import type { P } from '../shared.js';

export function Button({ props, onPress }: P) {
  const env = useEnv();
  const secondary = props.emphasis === 'secondary';
  return (
    <button type="button" aria-disabled={env.pending} onClick={() => !env.pending && onPress?.()} className={`min-h-11 cursor-pointer rounded-full px-lg py-2 font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus ${secondary ? 'border border-accent bg-surface text-accent' : 'bg-accent text-on-accent'}`}>
      {props.label}
    </button>
  );
}
