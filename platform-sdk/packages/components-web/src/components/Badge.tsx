'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { BADGE, statusTone, type P } from '../shared.js';

export function Badge({ props }: Pick<P, 'props' | 'unavailable'>) {
  return <span className={`inline-block rounded-full px-3 py-0.5 text-sm font-semibold ${BADGE[props.tone ?? statusTone(String(props.text))]}`}>{String(props.text ?? '').replace('_', ' ')}</span>;
}
