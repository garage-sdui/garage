'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { callGateway } from '../../../src/callGateway';
import { DISCARD_DRAFT, LOG_FUEL, SAVE_DRAFT, type Draft, type Saved, type Vehicle } from './queries';
import type { Place } from './StationMap';
import { StationStep } from './StationStep';
import { cost, empty, fromDraft, GRADES, LAST, reduce, STEPS, toDraft, toInput, today, type State, type Values } from './wizard';

const FOCUS = 'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus';
const PRIMARY = `inline-flex min-h-11 cursor-pointer items-center rounded-full bg-accent px-lg font-semibold text-on-accent aria-disabled:opacity-60 ${FOCUS}`;
const SECONDARY = `inline-flex min-h-11 cursor-pointer items-center rounded-full border border-accent bg-surface px-lg font-semibold text-accent ${FOCUS}`;
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const miles = (n: number) => `${n.toLocaleString('en-US')} miles`;

interface Props { vehicles: Vehicle[]; draft: Draft | null; vehicleId: string; start: Place; tiles: string }

export function FuelWizard({ vehicles, draft, vehicleId, start, tiles }: Props) {
  const router = useRouter();
  const [state, act] = useReducer(reduce, undefined, (): State => empty(vehicles.some((v) => v.id === vehicleId) ? vehicleId : vehicles.length === 1 ? vehicles[0]!.id : ''));
  const [asking, setAsking] = useState(draft !== null);
  const [sending, setSending] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState<Saved | undefined>();
  const { step, values, problems } = state;
  const vehicle = vehicles.find((v) => v.id === values.vehicleId);

  // A new step is a new page to someone who cannot see it: the heading is read out, or the first box to correct.
  const top = useRef<HTMLHeadingElement>(null);
  const shown = useRef({ step, asking, saved });
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const was = shown.current;
    shown.current = { step, asking, saved };
    if (Object.keys(problems).length > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    else if (was.step !== step || was.asking !== asking || was.saved !== saved) top.current?.focus();
  }, [step, asking, saved, problems]);

  // ---- the draft: kept at each step, one save at a time, so an older one never lands on a newer one ----
  const drafting = useRef<Promise<unknown>>(Promise.resolve());
  const keep = (next: State) => {
    const job = drafting.current.then(() => callGateway<{ saveFuelDraft: { step: number } | null }>(SAVE_DRAFT, { input: toDraft(next) })).then((r) => Boolean(r.data?.saveFuelDraft));
    drafting.current = job;
    return job;
  };
  const move = (action: { type: 'next' } | { type: 'go'; step: number }) => {
    const next = reduce(state, action);
    act(action);
    setTrouble('');
    if (next.step !== step) void keep(next).then((ok) => setNote(ok ? 'Saved as a draft.' : ''));
  };
  const later = async () => {
    if (await keep(state)) router.push('/fuel/list');
    else setTrouble('The draft could not be saved. Stay on this page, and try again in a moment.');
  };

  // ---- sending. The same fill-up keeps its key, so pressing twice, or again after no answer, saves it once. ----
  const sent = useRef({ body: '', key: '' });
  const send = async () => {
    if (sending) return;
    setSending(true);
    setTrouble('');
    const input = toInput(values);
    const body = JSON.stringify(input);
    if (sent.current.body !== body) sent.current = { body, key: crypto.randomUUID() };
    // A draft still on its way would come back after the fill-up is saved.
    await drafting.current;
    const { data, errors } = await callGateway<{ logFuel: { problems: { field: string; message: string }[]; log: Saved | null } }>(LOG_FUEL, { input }, sent.current.key);
    setSending(false);
    const answer = data?.logFuel;
    if (answer?.log) return void (setNote(''), setSaved(answer.log));
    if (answer && answer.problems.length > 0) {
      act({ type: 'refused', problems: answer.problems });
      return setTrouble(answer.problems.some((p) => p.field === '_') ? answer.problems.map((p) => p.message).join(' ') : 'Something needs correcting before this can be saved.');
    }
    setTrouble(`The fill-up was not saved. ${errors[0] ?? 'Try again in a moment.'}`);
  };

  const Title = ({ children }: { children: ReactNode }) => <h2 ref={top} tabIndex={-1} className="font-display text-lg outline-none">{children}</h2>;

  if (saved) {
    const sum = saved.vehicle?.fuelSummary;
    return (
      <section className="flex flex-col gap-md rounded-sm border border-line bg-surface p-lg">
        {Title({ children: 'Fill-up saved' })}
        <p>{money(saved.total)} at {saved.stationName}{saved.vehicle ? ` for the ${saved.vehicle.name}` : ''}.</p>
        {sum ? (
          <dl className="grid gap-md sm:grid-cols-3">
            {[['Fill-ups', String(sum.fills)], ['Spent so far', money(sum.spent)], ['Miles per gallon', sum.milesPerGallon === null ? 'After two full tanks' : String(sum.milesPerGallon)]].map(([k, v]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="font-display text-xl">{v}</dd></div>)}
          </dl>
        ) : null}
        <div className="flex flex-wrap gap-sm">
          <Link href="/fuel/list" className={PRIMARY}>See all fuel</Link>
          <button type="button" className={SECONDARY} onClick={() => { act({ type: 'start', state: empty() }); setSaved(undefined); router.refresh(); }}>Log another</button>
        </div>
      </section>
    );
  }

  if (asking && draft) {
    return (
      <section className="flex flex-col gap-md rounded-sm border border-line bg-surface p-lg">
        {Title({ children: 'You began a fill-up and did not finish it' })}
        <p className="text-muted">{[vehicles.find((v) => v.id === draft.vehicleId)?.name, draft.stationName].filter(Boolean).join(', ') || 'Nothing was chosen yet.'}</p>
        <div className="flex flex-wrap gap-sm">
          <button type="button" className={PRIMARY} onClick={() => { act({ type: 'start', state: fromDraft(draft, vehicles.map((v) => v.id)) }); setAsking(false); }}>Carry on</button>
          <button type="button" className={SECONDARY} onClick={() => { drafting.current = callGateway(DISCARD_DRAFT); setAsking(false); }}>Start again</button>
        </div>
      </section>
    );
  }

  const total = cost(values);
  const box = (name: keyof Values, label: string, more: { help?: string | undefined; type?: string; mode?: 'decimal' | 'numeric'; max?: string; placeholder?: string } = {}) => (
    <Box name={name} label={label} help={more.help} problem={problems[name]}>
      {(a) => <input {...a} name={name} type={more.type ?? 'text'} inputMode={more.mode} max={more.max} placeholder={more.placeholder} maxLength={80} autoComplete="off" value={String(values[name] ?? '')} onChange={(e) => act({ type: 'set', values: { [name]: e.target.value } })} className={inputClass(problems[name])} />}
    </Box>
  );

  return (
    <div className="flex flex-col gap-lg">
      <ol className="grid grid-cols-4 gap-sm" aria-label="Steps">
        {STEPS.map((name, i) => (
          <li key={name} aria-current={i === step ? 'step' : undefined} className={`border-t-4 pt-2 text-sm ${i === step ? 'border-accent font-semibold' : i < step ? 'border-accent' : 'border-line text-muted'}`}>
            {i < step ? <button type="button" onClick={() => move({ type: 'go', step: i })} className={`min-h-6 cursor-pointer underline ${FOCUS}`}>{name}<span className="sr-only"> (done, change it)</span></button> : name}
          </li>
        ))}
      </ol>

      {trouble ? <p role="alert" className="rounded-sm border-l-4 border-danger bg-danger-tint p-md">{trouble}</p> : null}

      <form ref={form} noValidate className="flex flex-col gap-lg" onSubmit={(e) => { e.preventDefault(); if (step === LAST) void send(); else move({ type: 'next' }); }}>
        {step === 0 ? (
          <fieldset className="flex flex-col gap-sm" aria-describedby={problems.vehicleId ? 'w-vehicleId-error' : undefined}>
            <legend className="contents">{Title({ children: 'Which vehicle did you fill up?' })}</legend>
            {vehicles.map((v, i) => (
              <label key={v.id} className="flex min-h-11 cursor-pointer items-center gap-md rounded-sm border border-muted bg-surface p-md has-checked:border-accent has-checked:bg-blush">
                <input type="radio" name="vehicleId" value={v.id} checked={values.vehicleId === v.id} aria-invalid={i === 0 && problems.vehicleId ? true : undefined} onChange={() => act({ type: 'set', values: { vehicleId: v.id } })} className="size-5 accent-accent" />
                <span><span className="block font-semibold">{v.name}</span>{v.fuelSummary?.milesPerGallon ? <span className="text-sm text-muted">{v.fuelSummary.milesPerGallon} miles per gallon so far</span> : null}</span>
              </label>
            ))}
            {problems.vehicleId ? <p id="w-vehicleId-error" className="text-sm font-semibold text-danger">{problems.vehicleId}</p> : null}
          </fieldset>
        ) : null}

        {step === 1 ? (
          <>
            {Title({ children: 'Where did you fill up?' })}
            <StationStep values={values} start={start} tiles={tiles} button={SECONDARY} onStation={(station) => act({ type: 'station', station })} />
            <div className="max-w-md">{box('stationName', 'Station', { help: 'Picked from the map, or typed if it is not there.' })}</div>
          </>
        ) : null}

        {step === 2 ? (
          <>
            {Title({ children: 'What does the receipt say?' })}
            <div className="grid max-w-2xl gap-md sm:grid-cols-2">
              {box('filledOn', 'Day', { type: 'date', max: today() })}
              {box('odometer', 'Odometer', { mode: 'numeric', help: vehicle?.fuelSummary?.lastOdometer ? `Last fill-up: ${miles(vehicle.fuelSummary.lastOdometer)}.` : vehicle?.odometer ? `The vehicle's record says ${miles(vehicle.odometer)}.` : undefined })}
              {box('gallons', 'Gallons', { mode: 'decimal' })}
              {box('pricePerGallon', 'Price of one gallon', { mode: 'decimal', placeholder: '3.19' })}
              <Box name="grade" label="Fuel" problem={problems.grade}>
                {(a) => <select {...a} name="grade" value={values.grade} onChange={(e) => act({ type: 'set', values: { grade: e.target.value } })} className={inputClass(problems.grade)}>{GRADES.map((g) => <option key={g} value={g}>{g[0]!.toUpperCase() + g.slice(1)}</option>)}</select>}
              </Box>
              <label className="flex min-h-11 cursor-pointer items-center gap-sm self-end"><input type="checkbox" name="full" checked={values.full} onChange={(e) => act({ type: 'set', values: { full: e.target.checked } })} className="size-5 accent-accent" />Filled to the top</label>
            </div>
            <p aria-live="polite">{total === undefined ? 'The cost shows here once both numbers are in.' : <>That comes to <strong>{money(total)}</strong>.</>}</p>
          </>
        ) : null}

        {step === LAST ? (
          <>
            {Title({ children: 'Is this right?' })}
            <dl className="max-w-2xl divide-y divide-line rounded-sm border border-line bg-surface">
              {([['Vehicle', vehicle?.name, 0], ['Station', values.stationName, 1], ['Day', new Date(`${values.filledOn}T12:00:00`).toLocaleDateString('en-US', { dateStyle: 'long' }), 2], ['Odometer', miles(Number(values.odometer.replaceAll(',', ''))), 2], ['Fuel', `${values.gallons} gallons of ${values.grade}${values.full ? ', filled to the top' : ''}`, 2], ['Cost', total === undefined ? '' : money(total), 2]] as [string, string | undefined, number][]).map(([k, v, at]) => (
                <div key={k} className="grid grid-cols-[1fr_auto] items-center gap-x-md p-md">
                  <dt className="text-sm text-muted">{k}</dt>
                  <dd className="row-start-2 font-semibold">{v}</dd>
                  <dd className="col-start-2 row-span-2 row-start-1"><button type="button" onClick={() => move({ type: 'go', step: at })} className={`min-h-6 cursor-pointer text-accent underline ${FOCUS}`}>Change<span className="sr-only"> {k.toLowerCase()}</span></button></dd>
                </div>
              ))}
            </dl>
          </>
        ) : null}

        <div className="flex flex-wrap items-center gap-sm">
          {step > 0 ? <button type="button" onClick={() => move({ type: 'go', step: step - 1 })} className={SECONDARY}>Back</button> : null}
          <button type="submit" aria-disabled={sending} className={PRIMARY}>{step === LAST ? (sending ? 'Saving…' : 'Save fill-up') : 'Next'}</button>
          <button type="button" onClick={() => void later()} className={`min-h-11 cursor-pointer px-sm text-accent underline ${FOCUS}`}>Finish later</button>
          <p role="status" className="text-sm text-muted">{note}</p>
        </div>
      </form>
    </div>
  );
}

const inputClass = (problem?: string) => `min-h-11 w-full rounded-sm border bg-surface px-3 py-2 ${FOCUS} ${problem ? 'border-danger' : 'border-muted'}`;
/** A label, a box, its help and what is wrong with it, tied together for a screen reader. */
function Box({ name, label, help, problem, children }: { name: string; label: string; help?: string | undefined; problem?: string | undefined; children: (a: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode }) {
  const id = `w-${name}`;
  const about = [help && `${id}-help`, problem && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">{label}</label>
      {children({ id, ...(problem && { 'aria-invalid': true as const }), ...(about && { 'aria-describedby': about }) })}
      {help ? <p id={`${id}-help`} className="text-sm text-muted">{help}</p> : null}
      {problem ? <p id={`${id}-error`} className="text-sm font-semibold text-danger">{problem}</p> : null}
    </div>
  );
}
