'use client';
import { pickedWords } from '@garage/renderer';
import { useEnv } from '../env.js';
import type { P } from '../shared.js';

export function PickedText({ props }: P) {
  const env = useEnv();
  const words = pickedWords(props.rows, props.picked, props.say, env.locale, env.timeZone);
  return words ? <p className="text-sm text-muted">{words}</p> : null;
}
