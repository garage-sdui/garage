'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import {  } from './Field.js';
import type { P } from '../../shared.js';

export function Checkbox(p: P) {
  const id = `f-${p.props.name}`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="flex min-h-11 items-center gap-sm font-semibold"><input id={id} type="checkbox" checked={Boolean(p.field?.value)} onChange={(e) => p.field?.set(e.target.checked)} className="size-5 accent-accent" />{p.props.label}</label>
      {p.field?.error ? <p role="alert" className="text-sm font-semibold text-danger">{p.field.error}</p> : null}
    </div>
  );
}
