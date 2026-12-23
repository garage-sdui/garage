'use client';
import { bindPath, firstBadStep, problemsIn, runActions, stepsOf } from '@garage/renderer';
import { Children, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useEnv } from '../env.js';
import type { P } from '../shared.js';

const FOCUS = 'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus';
const PRIMARY = `inline-flex min-h-11 cursor-pointer items-center rounded-full bg-accent px-lg font-semibold text-on-accent aria-disabled:opacity-60 ${FOCUS}`;
const SECONDARY = `inline-flex min-h-11 cursor-pointer items-center rounded-full border border-accent bg-surface px-lg font-semibold text-accent ${FOCUS}`;

/** Lets something inside a step, such as Review, go to another step. */
const StepsContext = createContext<{ go(step: number): void } | undefined>(undefined);
export const useSteps = () => useContext(StepsContext);

/** A form in steps. What is asked, checked and said comes from the screen file; the service checks everything again. */
export function Steps({ props, children, onSubmit, onLater, self }: P) {
  const env = useEnv();
  const { store, state, elements, id } = self;
  const steps = useMemo(() => stepsOf(elements, id), [elements, id]);
  const last = steps.length - 1;
  const path = bindPath(self.raw.value) ?? `/steps_${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  const saved = Number(props.value ?? (state[path.slice(1)] as unknown)) || 0;
  // A step is reached only through steps that are right, so a draft with a gap opens on the gap.
  const gap = steps.findIndex((s) => Object.keys(problemsIn(s.fields, state)).length > 0);
  const step = Math.max(0, Math.min(saved, gap < 0 ? last : gap, last));
  const [note, setNote] = useState('');
  const errors = (state.errors ?? {}) as Record<string, string>;

  const top = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const was = useRef({ step, errors });
  useEffect(() => {
    const before = was.current;
    was.current = { step, errors };
    if (errors !== before.errors && Object.keys(errors).length > 0) {
      // The service said no: open the first step with something to correct.
      const bad = firstBadStep(steps, errors);
      if (bad !== undefined && bad !== step) return store.set(path, bad);
    }
    // A new step is a new page to someone who cannot see it: the first box to correct, or the heading, is read out.
    const wrong = Object.keys(errors).length > 0 ? form.current?.querySelector<HTMLElement>('[aria-invalid="true"]') : null;
    if (wrong && (errors !== before.errors || step !== before.step)) wrong.focus();
    else if (step !== before.step) top.current?.focus();
  }, [step, errors, steps, store, path]);

  const go = (to: number) => {
    store.set('/errors', {});
    store.set(path, to);
    setNote('');
    if (props.draft) void env.keep(props.draft).then((ok) => setNote(ok ? 'Saved as a draft.' : ''));
  };
  const next = () => {
    const wrong = problemsIn(steps[step]!.fields, store.get());
    if (Object.keys(wrong).length > 0) store.set('/errors', wrong);
    else if (step < last) go(step + 1);
    else if (!env.pending) onSubmit?.();
  };
  const now = steps[step];
  if (!now) return null;
  return (
    <StepsContext value={{ go }}>
      <div className="flex flex-col gap-lg">
        <ol className="grid gap-sm" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Steps">
          {steps.map((s, i) => (
            <li key={s.id} aria-current={i === step ? 'step' : undefined} className={`border-t-4 pt-2 text-sm ${i === step ? 'border-accent font-semibold' : i < step ? 'border-accent' : 'border-line text-muted'}`}>
              {i < step ? <button type="button" onClick={() => go(i)} className={`min-h-6 cursor-pointer underline ${FOCUS}`}>{s.name}<span className="sr-only"> (done, change it)</span></button> : s.name}
            </li>
          ))}
        </ol>
        <form ref={form} noValidate className="flex flex-col gap-lg" onSubmit={(e) => { e.preventDefault(); next(); }}>
          <h2 ref={top} tabIndex={-1} className="font-display text-lg outline-none">{now.title}</h2>
          {Children.toArray(children).find((c) => (c as { key?: string }).key === `.$${now.id}`)}
          <div className="flex flex-wrap items-center gap-sm">
            {step > 0 ? <button type="button" onClick={() => go(step - 1)} className={SECONDARY}>Back</button> : null}
            <button type="submit" aria-disabled={env.pending} className={PRIMARY}>{step < last ? 'Next' : env.pending ? 'Saving…' : props.submitLabel ?? 'Save'}</button>
            {props.later ? <button type="button" onClick={() => void onLater?.(props.later.action)} className={`min-h-11 cursor-pointer px-sm text-accent underline ${FOCUS}`}>{props.later.label}</button> : null}
            <p role="status" className="text-sm text-muted">{note}</p>
          </div>
        </form>
      </div>
    </StepsContext>
  );
}
