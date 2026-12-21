'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ALERT, type P } from '../shared.js';

export function Alert({ props }: P) {
  return (
    <div role={props.tone === 'danger' ? 'alert' : 'status'} className={`rounded-sm border-l-4 p-md ${ALERT[props.tone]}`}>
      <p className="font-semibold">{props.title}</p>
      {props.message ? <p>{props.message}</p> : null}
    </div>
  );
}
