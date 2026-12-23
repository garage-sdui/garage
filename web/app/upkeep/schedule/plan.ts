import type { Request, Week } from './queries';

// What a week in the workshop is and what may happen to it, with no React in it. It runs on every move of the pointer,
// so it answers at once; the upkeep service checks the rules again when a week is saved.

/** Monday to Friday, in half days. */
export const SLOTS = 10;
export interface Card { id: string; title: string; vehicleId: string; vehicle: string; length: number }
export interface Job extends Card { bay: number; start: number }
export interface Plan { jobs: Job[]; waiting: Card[] }
export interface Place { bay: number; start: number; length: number }
/** A plan with one job in a new place, what else had to move for it, and why it may not stay there, if it may not. */
export interface Placed { plan: Plan; moved: string[]; problem?: string; clash?: string }

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const cardOf = (r: Request): Card => ({ id: r.id, title: r.title, vehicleId: r.vehicleId, vehicle: r.vehicle?.name ?? 'Vehicle name not available', length: clamp((r.estimatedDays ?? 1) * 2, 1, SLOTS) });
export const planOf = (w: Week): Plan => ({ jobs: w.jobs.map(({ request, ...at }) => ({ ...cardOf(request), ...at })), waiting: w.waiting.map(cardOf) });
export const find = (plan: Plan, id: string): Card | Job | undefined => plan.jobs.find((j) => j.id === id) ?? plan.waiting.find((c) => c.id === id);
const overlap = (a: Place, b: Place) => a.start < b.start + b.length && b.start < a.start + a.length;

/** A place inside the week and the bays, however far out the pointer is. */
export function inside(at: Place, bays: number): Place {
  const length = clamp(at.length, 1, SLOTS);
  return { bay: clamp(at.bay, 1, bays), length, start: clamp(at.start, 0, SLOTS - length) };
}

/** Puts a job somewhere. Whatever it lands on in that bay moves along behind it, and pushes what is after that. */
export function place(plan: Plan, id: string, at: Place, bayName = (bay: number) => `Bay ${bay}`): Placed {
  const card = find(plan, id);
  if (!card) return { plan, moved: [] };
  const job: Job = { ...card, ...at };
  const moved: string[] = [];
  let end = job.start + job.length;
  const others = plan.jobs.filter((j) => j.id !== id);
  const pushed = new Map<string, number>();
  for (const next of others.filter((j) => j.bay === job.bay && j.start + j.length > job.start).sort((a, b) => a.start - b.start)) {
    if (next.start < end) {
      pushed.set(next.id, end);
      moved.push(next.id);
    }
    end = Math.max(next.start, end) + next.length;
  }
  const jobs = [...others.map((j) => (pushed.has(j.id) ? { ...j, start: pushed.get(j.id)! } : j)), job];
  const next: Plan = { jobs, waiting: plan.waiting.filter((c) => c.id !== id) };
  if (end > SLOTS && moved.length > 0) return { plan: next, moved, problem: `No room in ${bayName(job.bay)} for the jobs after it.` };
  // One vehicle cannot be in two bays. A job that was pushed can cause it too.
  for (const a of jobs) for (const b of jobs) if (a.id < b.id && a.vehicleId === b.vehicleId && overlap(a, b)) {
    const other = a.id === id ? b : a;
    return { plan: next, moved, clash: other.id, problem: `The ${other.vehicle} is in ${bayName(other.bay)} then.` };
  }
  return { plan: next, moved };
}

/** Takes a job off the week. It waits again. */
export function takeOff(plan: Plan, id: string): Plan {
  const job = plan.jobs.find((j) => j.id === id);
  if (!job) return plan;
  const { bay: _bay, start: _start, ...card } = job;
  return { jobs: plan.jobs.filter((j) => j.id !== id), waiting: [...plan.waiting, card] };
}

/** The first place a job fits without moving anything, for someone who has no pointer to point with. */
export function firstFree(plan: Plan, card: Card, bays: number): Place {
  for (let start = 0; start + card.length <= SLOTS; start += 1) for (let bay = 1; bay <= bays; bay += 1) {
    const tried = place(plan, card.id, { bay, start, length: card.length });
    if (!tried.problem && tried.moved.length === 0) return { bay, start, length: card.length };
  }
  return inside({ bay: 1, start: 0, length: card.length }, bays);
}

// ---- undo and redo: every change is a new plan, and the old ones are kept ----
export interface History { past: Plan[]; now: Plan; future: Plan[] }
export type Change = { type: 'load'; plan: Plan } | { type: 'change'; plan: Plan } | { type: 'undo' } | { type: 'redo' };
export function remember(h: History, change: Change): History {
  switch (change.type) {
    case 'load': return { past: [], now: change.plan, future: [] };
    case 'change': return same(h.now, change.plan) ? h : { past: [...h.past, h.now].slice(-100), now: change.plan, future: [] };
    case 'undo': return h.past.length === 0 ? h : { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] };
    case 'redo': return h.future.length === 0 ? h : { past: [...h.past, h.now], now: h.future[0]!, future: h.future.slice(1) };
  }
}
const key = (p: Plan) => p.jobs.map((j) => `${j.id}:${j.bay}:${j.start}:${j.length}`).sort().join('|');
export const same = (a: Plan, b: Plan) => key(a) === key(b);

/** What is sent to be saved. */
export const toSave = (plan: Plan) => plan.jobs.map(({ id, bay, start, length }) => ({ requestId: id, bay, start, length }));

// ---- days, in words ----
const DAY = 86_400_000;
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
export const dayName = (day: string, style: 'short' | 'long' = 'short') => new Intl.DateTimeFormat('en-US', { weekday: style, month: style, day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
/** "Bay 2, from Tuesday, December 22 in the morning, 3 half days", for someone who hears the page. */
export const spoken = (week: string, at: Place, bayName: string) =>
  `${bayName}, from ${dayName(addDays(week, Math.floor(at.start / 2)), 'long')} in the ${at.start % 2 === 0 ? 'morning' : 'afternoon'}, ${at.length} half day${at.length === 1 ? '' : 's'}`;
