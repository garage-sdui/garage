// The rules of a week in the workshop, with no database in them. The page that plans by dragging has rules of its own,
// so it can answer at once; these are the ones that count.

export const BAYS = [{ id: 1, name: 'Bay 1' }, { id: 2, name: 'Bay 2' }, { id: 3, name: 'Bay 3' }] as const;
/** Monday to Friday, in half days: 0 is Monday morning, 9 is Friday afternoon. */
export const SLOTS = 10;
export const HALVES = ['morning', 'afternoon'] as const;

export interface PlannedJob { requestId: string; bay: number; start: number; length: number }
export interface Problem { field: string; message: string }

const DAY = 86_400_000;
const dateOf = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day ? date : undefined;
};
/** The Monday of the week a day is in, or nothing when it is not a day. */
export function mondayOf(day: string): string | undefined {
  const date = dateOf(day);
  return date && new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
}
/** The half day of its week, or nothing at a weekend. */
export function slotOf(day: string, half: string): number | undefined {
  const date = dateOf(day);
  const weekday = date ? (date.getUTCDay() + 6) % 7 : 7;
  return weekday > 4 ? undefined : weekday * 2 + (half === 'afternoon' ? 1 : 0);
}

const overlap = (a: PlannedJob, b: PlannedJob) => a.start < b.start + b.length && b.start < a.start + a.length;

/** What is wrong with a plan, for each job in the order given. `vehicles` holds the requests that may be planned. */
export function planProblems(jobs: readonly PlannedJob[], vehicles: ReadonlyMap<string, string>): Problem[] {
  return jobs.flatMap((job, i) => {
    const before = jobs.slice(0, i);
    const say = (message: string) => [{ field: job.requestId, message }];
    if (!vehicles.has(job.requestId)) return say('That request is not one of yours, or it is done.');
    if (before.some((b) => b.requestId === job.requestId)) return say('That job is planned twice.');
    if (!BAYS.some((b) => b.id === job.bay)) return say('There is no such bay.');
    if (!Number.isInteger(job.start) || !Number.isInteger(job.length) || job.start < 0 || job.length < 1 || job.start + job.length > SLOTS) return say('The job does not fit in the week.');
    if (before.some((b) => b.bay === job.bay && overlap(b, job))) return say(`Bay ${job.bay} already has a job at that time.`);
    if (before.some((b) => vehicles.get(b.requestId) === vehicles.get(job.requestId) && overlap(b, job))) return say('That vehicle is in another bay at that time.');
    return [];
  });
}
