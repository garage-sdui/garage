'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEnv } from '../env.js';
import { Bar, type P } from '../shared.js';

export function Heading({ props }: P) {
  const env = useEnv();
  return (
    <div>
      <h1 className="font-display text-xl leading-tight sm:text-2xl">{env.waiting && props.text === undefined ? <Bar w="w-48" /> : props.text}</h1>
      {props.subtitle ? <p className="mt-1 text-muted">{props.subtitle}</p> : null}
    </div>
  );
}
