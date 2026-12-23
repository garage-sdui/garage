'use client';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent, type PointerEvent as Press } from 'react';
import { callGateway } from '../../../src/callGateway';
import { addDays, dayName, find, firstFree, inside, mondayOf, place, planOf, remember, same, SLOTS, spoken, takeOff, toSave, type Card, type Job, type Place, type Placed } from './plan';
import { SAVE, WEEK, type Saved, type Week } from './queries';

const FOCUS = 'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus';
const PRIMARY = `inline-flex min-h-11 cursor-pointer items-center rounded-full bg-accent px-lg font-semibold text-on-accent aria-disabled:cursor-default aria-disabled:opacity-60 ${FOCUS}`;
const SECONDARY = `inline-flex min-h-11 cursor-pointer items-center rounded-full border border-accent bg-surface px-md font-semibold text-accent disabled:cursor-default disabled:opacity-50 ${FOCUS}`;
const DAYS = [0, 1, 2, 3, 4];

/** A job on the move. `at` is where it would land, or nothing when it is over the waiting list. */
interface Held { id: string; how: 'move' | 'stretch' | 'keys'; at: Place | undefined; x: number; y: number }
/** What a pointer took hold of, before it has moved far enough to be a drag. */
interface Grip { id: string; how: 'move' | 'stretch'; x: number; y: number; from: Place; grabbed: number }

/**
 * The week in the workshop. A job follows the pointer, and on every move the whole week is worked out again: what it
 * would push along, and whether a vehicle would be in two places. The server hears nothing until the week is saved.
 */
export function Schedule({ initial, today }: { initial: Week; today: string }) {
  const [base, setBase] = useState(initial);
  const [history, change] = useReducer(remember, undefined, () => ({ past: [], now: planOf(initial), future: [] }));
  const [held, setHeld] = useState<Held | undefined>();
  const [note, setNote] = useState<{ words: string; bad?: boolean; reload?: boolean } | undefined>();
  const [heard, setHeard] = useState('');
  const [busy, setBusy] = useState(false);
  const plan = history.now;
  const saved = useMemo(() => planOf(base), [base]);
  const dirty = !same(plan, saved);
  const bayName = useCallback((bay: number) => base.bays.find((b) => b.id === bay)?.name ?? `Bay ${bay}`, [base]);
  const bays = base.bays.length;

  const placed: Placed | undefined = held?.at ? place(plan, held.id, held.at, bayName) : undefined;
  // While a place is refused, the others stay where they are and only the held job shows where it is.
  const shown = placed ? (placed.problem ? { ...plan, waiting: plan.waiting.filter((c) => c.id !== held!.id), jobs: [...plan.jobs.filter((j) => j.id !== held!.id), placed.plan.jobs.find((j) => j.id === held!.id)!] } : placed.plan) : plan;

  const grid = useRef<HTMLDivElement>(null);
  const tray = useRef<HTMLElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const grip = useRef<Grip | undefined>(undefined);
  // The newest of everything, for listeners on the window that are added once for each drag.
  const live = useRef({ plan, held, placed });
  useEffect(() => { live.current = { plan, held, placed }; });

  // ---- a job that is moved with the keys goes from the list to the week: the focus goes with it ----
  const follow = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!follow.current) return;
    page.current?.querySelector<HTMLElement>(`[data-job="${CSS.escape(follow.current)}"]`)?.focus();
    if (!held) follow.current = undefined;
  }, [held, plan]);

  const drop = useCallback((id: string, at: Place | undefined) => {
    const { plan: now } = live.current;
    const card = find(now, id);
    if (!card) return;
    if (!at) {
      if ('bay' in card) setHeard(`${card.title} is waiting again.`);
      return change({ type: 'change', plan: takeOff(now, id) });
    }
    const out = place(now, id, at, bayName);
    if (out.problem) {
      setNote({ words: `${card.title} was put back. ${out.problem}`, bad: true });
      return setHeard(`Put back. ${out.problem}`);
    }
    setNote(undefined);
    setHeard(`${card.title} is in ${spoken(base.week, at, bayName(at.bay))}.${out.moved.length ? ` ${out.moved.length} moved along.` : ''}`);
    change({ type: 'change', plan: out.plan });
  }, [base.week, bayName]);

  // ---- the pointer ----
  /** The bay and half day under a point, not held to the week: a job may be let go of outside it. */
  const under = (x: number, y: number) => {
    const box = grid.current!.getBoundingClientRect();
    return { bay: Math.floor(((y - box.top) / box.height) * bays) + 1, slot: ((x - box.left) / box.width) * SLOTS };
  };
  const take = (e: Press<HTMLElement>, card: Card | Job, how: Grip['how']) => {
    if (e.button !== 0 || held) return;
    e.stopPropagation();
    const from = 'bay' in card ? { bay: card.bay, start: card.start, length: card.length } : { bay: 1, start: 0, length: card.length };
    grip.current = { id: card.id, how, x: e.clientX, y: e.clientY, from, grabbed: 'bay' in card ? Math.floor(under(e.clientX, e.clientY).slot) - card.start : 0 };
    const move = (m: PointerEvent) => {
      const g = grip.current;
      if (!g) return;
      if (!live.current.held && Math.hypot(m.clientX - g.x, m.clientY - g.y) < 4) return;
      m.preventDefault();
      const { bay, slot } = under(m.clientX, m.clientY);
      if (g.how === 'stretch') return setHeld({ id: g.id, how: g.how, x: m.clientX, y: m.clientY, at: inside({ ...g.from, length: Math.min(SLOTS - g.from.start, Math.max(1, Math.round(slot - g.from.start))) }, bays) });
      const out = tray.current!.getBoundingClientRect();
      const overTray = m.clientX >= out.left && m.clientX <= out.right && m.clientY >= out.top && m.clientY <= out.bottom;
      setHeld({ id: g.id, how: g.how, x: m.clientX, y: m.clientY, at: overTray ? undefined : inside({ bay, start: Math.floor(slot) - g.grabbed, length: g.from.length }, bays) });
    };
    const end = (keep: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', escape);
      const h = live.current.held;
      grip.current = undefined;
      setHeld(undefined);
      if (keep && h) drop(h.id, h.at);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const escape = (k: globalThis.KeyboardEvent) => { if (k.key === 'Escape') cancel(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', escape);
  };

  // ---- the keys: take hold with Enter, move with the arrows, let go with Enter ----
  const say = (id: string, at: Place) => {
    const out = place(plan, id, at, bayName);
    setHeard(`${spoken(base.week, at, bayName(at.bay))}.${out.problem ? ` ${out.problem}` : out.moved.length ? ` Moves ${out.moved.length} along.` : ''}`);
  };
  const keys = (e: KeyboardEvent, card: Card | Job) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const holding = held?.how === 'keys' && held.id === card.id ? held : undefined;
    if (!holding) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const at = 'bay' in card ? { bay: card.bay, start: card.start, length: card.length } : firstFree(plan, card, bays);
        follow.current = card.id;
        setHeld({ id: card.id, how: 'keys', at, x: 0, y: 0 });
        setHeard(`Holding ${card.title}. ${spoken(base.week, at, bayName(at.bay))}. Arrows move it, Shift and arrows change its length, Enter lets go, Escape puts it back.`);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && 'bay' in card) {
        e.preventDefault();
        follow.current = card.id;
        drop(card.id, undefined);
      }
      return;
    }
    const step = ({ ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] } as Record<string, [number, number]>)[e.key];
    const at = holding.at!;
    if (step) {
      e.preventDefault();
      const next = e.shiftKey ? (step[1] ? { ...at, length: Math.max(1, Math.min(SLOTS - at.start, at.length + step[1])) } : at) : inside({ bay: at.bay + step[0], start: at.start + step[1], length: at.length }, bays);
      follow.current = card.id;
      setHeld({ ...holding, at: next });
      say(card.id, next);
    } else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
      e.preventDefault();
      follow.current = card.id;
      setHeld(undefined);
      if (e.key === 'Escape') setHeard('Put back.');
      else drop(card.id, at);
    }
  };

  const step = useCallback((type: 'undo' | 'redo') => { change({ type }); setNote(undefined); setHeard(type === 'undo' ? 'Undone.' : 'Done again.'); }, []);
  useEffect(() => {
    const listen = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || live.current.held) return;
      const k = e.key.toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      e.preventDefault();
      step(k === 'y' || e.shiftKey ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [step]);

  // ---- saving, and other weeks ----
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);
  const show = (week: Week) => { setBase(week); change({ type: 'load', plan: planOf(week) }); };
  const load = async (monday: string, asked = false) => {
    if (busy || (dirty && !asked && !confirm('This week has changes that are not saved. Leave them?'))) return;
    setBusy(true);
    const { data, errors } = await callGateway<{ workshopWeek: Week | null }>(WEEK, { week: monday });
    setBusy(false);
    if (!data?.workshopWeek) return setNote({ words: `That week could not be loaded. ${errors[0] ?? ''}`, bad: true });
    show(data.workshopWeek);
    setNote(undefined);
    window.history.replaceState(null, '', `/upkeep/schedule?week=${monday}`);
  };
  const save = async () => {
    if (busy || !dirty) return;
    setBusy(true);
    const { data, errors } = await callGateway<{ saveWorkshopPlan: Saved | null }>(SAVE, { input: { week: base.week, version: base.version, jobs: toSave(plan) } });
    setBusy(false);
    const answer = data?.saveWorkshopPlan;
    if (answer?.week) { show(answer.week); return setNote({ words: 'The week is saved.' }); }
    if (answer?.stale) return setNote({ words: 'Someone else changed this week while you were planning. Your changes are not saved.', bad: true, reload: true });
    if (answer?.problems.length) return setNote({ words: answer.problems.map((p) => `${find(plan, p.field)?.title ?? 'A job'}: ${p.message}`).join(' '), bad: true });
    setNote({ words: `The week was not saved. ${errors[0] ?? 'Try again in a moment.'}`, bad: true });
  };

  const turn = new Map([...plan.jobs].sort((a, b) => a.bay - b.bay || a.start - b.start).map((j, i) => [j.id, i]));
  const order = (id: string) => turn.get(id) ?? turn.size;
  const thisMonday = mondayOf(today);
  const heldCard = held && find(plan, held.id);
  const refused = Boolean(placed?.problem);
  const look = (id: string) =>
    held?.id === id ? (refused ? 'z-20 border-danger bg-danger-tint text-ink shadow-lg' : 'z-20 border-accent bg-accent text-on-accent shadow-lg')
      : placed?.clash === id ? 'border-danger bg-danger-tint text-ink'
      : placed && !refused && placed.moved.includes(id) ? 'border-warning bg-warning-tint text-ink'
      : 'border-info bg-info-tint text-ink';

  return (
    <div ref={page} className={`flex flex-col gap-md ${held && held.how !== 'keys' ? 'cursor-grabbing select-none' : ''}`}>
      <div className="flex flex-wrap items-center gap-sm">
        <button type="button" className={SECONDARY} disabled={busy} onClick={() => void load(addDays(base.week, -7))}>Earlier week</button>
        <h2 className="font-display text-lg">Week of {dayName(base.week, 'long').replace(/^\w+, /, '')}</h2>
        <button type="button" className={SECONDARY} disabled={busy} onClick={() => void load(addDays(base.week, 7))}>Later week</button>
        {base.week !== thisMonday ? <button type="button" className={SECONDARY} disabled={busy} onClick={() => void load(thisMonday)}>This week</button> : null}
        <span className="grow" />
        <button type="button" className={SECONDARY} disabled={history.past.length === 0} onClick={() => step('undo')}>Undo</button>
        <button type="button" className={SECONDARY} disabled={history.future.length === 0} onClick={() => step('redo')}>Redo</button>
        <button type="button" className={PRIMARY} aria-disabled={busy || !dirty} onClick={() => void save()}>{busy ? 'One moment…' : 'Save the week'}</button>
      </div>

      <p role="status" className={`min-h-11 rounded-sm border-l-4 p-sm text-sm ${placed?.problem || note?.bad ? 'border-danger bg-danger-tint' : note ? 'border-success bg-success-tint' : 'border-line'}`}>
        {placed?.problem ?? note?.words ?? (dirty ? 'You have changes that are not saved.' : 'Drag a job onto the week. Pull its right edge to make it longer.')}
        {note?.reload && !placed ? <> <button type="button" className="min-h-6 cursor-pointer font-semibold underline" onClick={() => void load(base.week, true)}>Show their version</button></> : null}
      </p>
      <p className="sr-only" aria-live="assertive">{heard}</p>
      <p id="how" className="sr-only">Press Enter to take hold of a job, then move it with the arrow keys. Delete takes it off the week.</p>

      <div className="overflow-x-auto rounded-sm border border-line bg-surface" tabIndex={0} role="group" aria-label="The week">
        <div className="min-w-[760px]">
          <div className="flex border-b border-line">
            <div className="w-20 shrink-0" />
            {DAYS.map((d) => {
              const day = addDays(base.week, d);
              return <div key={d} aria-current={day === today ? 'date' : undefined} className={`flex-1 border-l border-line p-sm text-center text-sm ${day === today ? 'bg-blush font-semibold' : 'text-muted'}`}>{dayName(day)}</div>;
            })}
          </div>
          <div className="flex">
            <div className="w-20 shrink-0">{base.bays.map((b) => <div key={b.id} className="flex h-24 items-center border-b border-line px-sm font-semibold last:border-b-0">{b.name}</div>)}</div>
            <div ref={grid} data-testid="week" className="relative flex-1">
              {base.bays.map((b) => (
                <div key={b.id} className="flex h-24 border-b border-line last:border-b-0" aria-hidden="true">
                  {DAYS.map((d) => <div key={d} className="flex flex-1 border-l border-line"><div className="flex-1 border-r border-dashed border-line" /><div className="flex-1" /></div>)}
                </div>
              ))}
              {/* Tab reaches them by bay, then by time, as they were before the job in hand was taken: it keeps its turn while it moves. */}
              {[...shown.jobs].sort((a, b) => order(a.id) - order(b.id)).map((j) => (
                <div key={j.id} onPointerDown={(e) => take(e, find(plan, j.id)!, 'move')} style={{ left: `${(j.start / SLOTS) * 100}%`, width: `${(j.length / SLOTS) * 100}%`, top: `${((j.bay - 1) / bays) * 100}%`, height: `${100 / bays}%` }}
                  className={`absolute touch-none p-1 ${held?.id === j.id ? '' : 'transition-[left,width] duration-150 motion-reduce:transition-none'}`}>
                  <button type="button" data-job={j.id} aria-describedby="how" onKeyDown={(e) => keys(e, find(plan, j.id)!)} aria-label={`${j.title}, ${j.vehicle}. ${spoken(base.week, j, bayName(j.bay))}`}
                    className={`flex h-full w-full cursor-grab flex-col justify-center overflow-hidden rounded-sm border-2 px-sm text-left text-sm ${look(j.id)} ${FOCUS}`}>
                    <span className="truncate font-semibold">{j.title}</span><span className="truncate">{j.vehicle}</span>
                  </button>
                  <span data-stretch={j.id} onPointerDown={(e) => take(e, find(plan, j.id)!, 'stretch')} aria-hidden="true" className="absolute inset-y-1 right-1 flex w-4 cursor-ew-resize touch-none items-center justify-center"><span className="h-6 w-1 rounded-full bg-current opacity-50" /></span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <section ref={tray} aria-labelledby="waiting" className={`rounded-sm border-2 border-dashed p-md ${held && !held.at ? 'border-accent bg-blush' : 'border-line'}`}>
        <h2 id="waiting" className="mb-sm font-display text-lg">Waiting ({shown.waiting.length})</h2>
        {plan.waiting.length === 0 ? <p className="text-muted">Everything is planned. Drop a job here to take it off the week.</p> : null}
        <div className="flex flex-wrap gap-sm">
          {/* The card in hand leaves a pale copy here. Without it the list could get shorter, and the week would shift under the pointer. */}
          {plan.waiting.map((c) => (
            <button key={c.id} type="button" {...(held?.id === c.id ? { 'aria-hidden': true, tabIndex: -1 } : { 'data-job': c.id })} aria-describedby="how" onPointerDown={(e) => take(e, c, 'move')} onKeyDown={(e) => keys(e, c)} aria-label={`${c.title}, ${c.vehicle}. Waiting, ${c.length} half days`}
              className={`min-h-11 cursor-grab touch-none rounded-sm border-2 px-md py-sm text-left text-sm ${held?.id === c.id ? 'opacity-40' : ''} border-line bg-surface ${FOCUS}`}>
              <span className="block font-semibold">{c.title}</span><span className="text-muted">{c.vehicle}, {c.length / 2} day{c.length === 2 ? '' : 's'}</span>
            </button>
          ))}
        </div>
      </section>

      {held && held.how === 'move' && heldCard ? (
        <div aria-hidden="true" className={`pointer-events-none fixed top-0 left-0 z-30 rounded-full px-md py-1 text-sm font-semibold text-on-accent shadow-lg ${refused ? 'bg-danger' : 'bg-ink'}`} style={{ transform: `translate(${held.x + 14}px, ${held.y + 14}px)` }}>
          {refused ? 'Not here' : held.at ? `${bayName(held.at.bay)}, ${dayName(addDays(base.week, Math.floor(held.at.start / 2)))}${placed?.moved.length ? `, moves ${placed.moved.length}` : ''}` : 'Take off the week'}
        </div>
      ) : null}
    </div>
  );
}
