'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { P } from '../shared.js';

export function Grid({ props, children }: P) {
  return <div className={`grid gap-md ${props.minWidth === 'wide' ? 'grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))]' : 'grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))]'}`}>{children}</div>;
}
