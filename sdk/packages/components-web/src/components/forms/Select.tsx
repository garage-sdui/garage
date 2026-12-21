'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Field, asText, inputClass } from './Field.js';
import type { P } from '../../shared.js';

export const Select = (p: P) => {
  const options: { value: string; label: string }[] = Array.isArray(p.props.options) ? p.props.options : [];
  return <Field props={p.props} field={p.field}>{(id, d) => <select id={id} name={p.props.name} value={asText(p.field?.value)} aria-invalid={Boolean(p.field?.error)} aria-describedby={d} onChange={(e) => p.field?.set(e.target.value)} className={inputClass(p.field?.error)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}</Field>;
};
