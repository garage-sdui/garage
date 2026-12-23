'use client';
import { optionsOf, wordsFor } from '@garage/renderer';
import { useEnv } from '../../env.js';
import { Field, asText, inputClass } from './Field.js';
import type { P } from '../../shared.js';

export function Select(p: P) {
  const env = useEnv();
  const options = optionsOf(p.props);
  if (p.props.look !== 'cards') return <Field props={p.props} field={p.field}>{(id, d) => <select id={id} name={p.props.name} value={asText(p.field?.value)} aria-invalid={Boolean(p.field?.error)} aria-describedby={d} onChange={(e) => p.field?.set(e.target.value)} className={inputClass(p.field?.error)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}</Field>;
  const error = p.field?.error;
  return (
    <fieldset className="flex flex-col gap-sm" aria-describedby={error ? `f-${p.props.name}-error` : undefined}>
      <legend className="mb-2 font-semibold">{p.props.label}</legend>
      {options.map((o, i) => {
        const detail = p.props.detail ? wordsFor(o, [p.props.detail], env.locale, env.timeZone) : undefined;
        return (
          <label key={o.value} className="flex min-h-11 cursor-pointer items-center gap-md rounded-sm border border-muted bg-surface p-md has-checked:border-accent has-checked:bg-blush">
            <input type="radio" name={p.props.name} value={o.value} checked={p.field?.value === o.value} aria-invalid={i === 0 && error ? true : undefined} onChange={() => p.field?.set(o.value)} className="size-5 accent-accent" />
            <span><span className="block font-semibold">{o.label}</span>{detail ? <span className="text-sm text-muted">{detail}</span> : null}</span>
          </label>
        );
      })}
      {error ? <p id={`f-${p.props.name}-error`} role="alert" className="text-sm font-semibold text-danger">{error}</p> : null}
    </fieldset>
  );
}
