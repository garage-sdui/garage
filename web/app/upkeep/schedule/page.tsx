import type { Metadata } from 'next';
import { ask, fetchScreen } from '../../../src/gateway';
import { screenProblem } from '../../../src/ScreenProblem';
import { mondayOf } from './plan';
import { WEEK, type Week } from './queries';
import { Schedule } from './Schedule';

// A native page: planning by dragging. Every move of the pointer works the whole week out again, which is behaviour, not
// something a screen file can say. It stands in for the server-driven screen upkeep.schedule at the same address, a list
// and a plain form, which the phone app draws. Owned by the upkeep team (see CODEOWNERS).
export const metadata: Metadata = { title: 'Upkeep · Workshop' };
export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  const asked = (await searchParams).week;
  const today = new Date().toISOString().slice(0, 10);
  const week = mondayOf(typeof asked === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : today);
  try {
    // The screen decides who may open this, and whether it is on, as for every native page.
    const [, { workshopWeek }] = await Promise.all([fetchScreen('upkeep.schedule', {}), ask<{ workshopWeek: Week | null }>(WEEK, { week })]);
    return (
      <div className="flex flex-col gap-lg">
        <div><h1 className="font-display text-xl leading-tight sm:text-2xl">Workshop</h1><p className="mt-1 text-muted">Plan the week by dragging. Jobs in the way move along.</p></div>
        {workshopWeek ? <Schedule initial={workshopWeek} today={today} /> : <p role="alert" className="rounded-sm border-l-4 border-danger bg-danger-tint p-md">The week could not be loaded. Try again in a moment.</p>}
      </div>
    );
  } catch (error) {
    return screenProblem(error, `/upkeep/schedule?week=${week}`);
  }
}
