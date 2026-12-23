'use client';
import { calculate } from '@garage/renderer';
import { useEnv } from '../env.js';
import { show, type P } from '../shared.js';

export function Calculated({ props }: P) {
  const env = useEnv();
  const sum = calculate(props.op, props.values);
  return <p aria-live="polite">{sum === undefined ? <span className="text-muted">{props.empty ?? `${props.label}: —`}</span> : <>{props.label}: <strong>{show(sum, props.format, env)}</strong></>}</p>;
}
