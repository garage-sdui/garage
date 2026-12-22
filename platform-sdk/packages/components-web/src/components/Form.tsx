'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEnv } from '../env.js';
import type { P } from '../shared.js';

export function Form({ props, children, onSubmit }: P) {
  const env = useEnv();
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (!env.pending) onSubmit?.(); }} className="flex max-w-xl flex-col gap-md">
      {children}
      {onSubmit ? <div><button type="submit" aria-disabled={env.pending} className="min-h-11 cursor-pointer rounded-full bg-accent px-lg py-2 font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus">{props.submitLabel ?? 'Save'}</button></div> : null}
    </form>
  );
}
