'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { P } from '../shared.js';

export function Card({ props, children }: P) {
  return (
    <section className="min-w-0 rounded-sm border border-line bg-surface p-md">
      {props.title ? <h3 className="mb-sm font-display text-lg">{props.title}</h3> : null}
      <div className="flex flex-col gap-sm">{children}</div>
    </section>
  );
}
