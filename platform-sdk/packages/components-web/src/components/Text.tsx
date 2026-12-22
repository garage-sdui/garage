'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { TONE, type P } from '../shared.js';

export function Text({ props }: P) {
  return <p className={`leading-normal ${TONE[props.tone ?? 'default']}`}>{props.text}</p>;
}
