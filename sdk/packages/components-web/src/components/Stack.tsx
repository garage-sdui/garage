'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { GAP, type P } from '../shared.js';

export function Stack({ props, children }: P) {
  const horizontal = props.direction === 'horizontal';
  return <div className={`flex min-w-0 ${horizontal ? 'flex-row flex-wrap items-center' : 'flex-col'} ${GAP[(props.gap as keyof typeof GAP) ?? 'md']}`}>{children}</div>;
}
