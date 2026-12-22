'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Field, asText, inputClass } from './Field.js';
import type { P } from '../../shared.js';

export const NumberField = (p: P) => (
  <Field props={p.props} field={p.field}>{(id, d) => <input id={id} name={p.props.name} type="number" inputMode="decimal" min={p.props.min} max={p.props.max} value={asText(p.field?.value)} aria-invalid={Boolean(p.field?.error)} aria-describedby={d} onChange={(e) => p.field?.set(e.target.value === '' ? '' : Number(e.target.value))} className={inputClass(p.field?.error)} />}</Field>
);
