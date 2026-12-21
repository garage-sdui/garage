'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Field, asText, inputClass } from './Field.js';
import type { P } from '../../shared.js';

export const TextField = (p: P) => (
  <Field props={p.props} field={p.field}>{(id, d) => <input id={id} name={p.props.name} type="text" value={asText(p.field?.value)} maxLength={p.props.maxLength} placeholder={p.props.placeholder} aria-invalid={Boolean(p.field?.error)} aria-describedby={d} onChange={(e) => p.field?.set(e.target.value)} className={inputClass(p.field?.error)} />}</Field>
);
