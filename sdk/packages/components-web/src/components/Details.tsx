'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { P } from '../shared.js';

export function Details({ props, children }: P) {
  return (
    <details className="rounded-sm border border-line bg-surface p-md">
      <summary className="cursor-pointer font-semibold">{props.summary}</summary>
      <div className="mt-sm flex flex-col gap-sm">{children}</div>
    </details>
  );
}
