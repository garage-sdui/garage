'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { P } from '../shared.js';

export function EmptyState({ props }: P) {
  return (
    <div className="rounded-sm border border-dashed border-line bg-surface p-lg text-center">
      <p className="font-display text-lg">{props.title}</p>
      {props.message ? <p className="mt-1 text-muted">{props.message}</p> : null}
    </div>
  );
}
