'use client';
import { reviewRows, stepsOf } from '@garage/renderer';
import { normTypeOf } from '@garage/screen-schema';
import { useEnv } from '../env.js';
import type { P } from '../shared.js';
import { useSteps } from './Steps.js';

export function Review({ props, self }: P) {
  const env = useEnv();
  const steps = useSteps();
  const parent = Object.keys(self.elements).find((id) => normTypeOf(self.elements[id]!.type) === 'Steps');
  const rows = reviewRows(self.elements, props.fields, self.state, parent ? stepsOf(self.elements, parent) : [], env.locale, env.timeZone);
  return (
    <dl className="max-w-2xl divide-y divide-line rounded-sm border border-line bg-surface">
      {rows.map((r) => (
        <div key={r.name} className="grid grid-cols-[1fr_auto] items-center gap-x-md p-md">
          <dt className="text-sm text-muted">{r.label}</dt>
          <dd className="row-start-2 font-semibold">{r.value}</dd>
          {steps && r.step !== undefined ? <dd className="col-start-2 row-span-2 row-start-1"><button type="button" onClick={() => steps.go(r.step!)} className="min-h-6 cursor-pointer text-accent underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus">Change<span className="sr-only"> {r.label}</span></button></dd> : null}
        </div>
      ))}
    </dl>
  );
}
