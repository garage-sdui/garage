'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ReactNode } from 'react';
import type { P } from '../../shared.js';

export const inputClass = (error?: string) => `min-h-11 w-full rounded-sm border bg-surface px-3 py-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus ${error ? 'border-danger' : 'border-muted'}`;
export function Field({ props, field, children }: { props: Record<string, any>; field?: P['field']; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = `f-${props.name}`;
  const describedBy = [props.help ? `${id}-help` : '', field?.error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">{props.label}</label>
      {children(id, describedBy)}
      {props.help ? <p id={`${id}-help`} className="text-sm text-muted">{props.help}</p> : null}
      {field?.error ? <p id={`${id}-error`} role="alert" className="text-sm font-semibold text-danger">{field.error}</p> : null}
    </div>
  );
}
export const asText = (v: unknown) => (v === null || v === undefined ? '' : String(v));
