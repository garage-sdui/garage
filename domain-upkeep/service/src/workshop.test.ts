import { describe, expect, it } from 'vitest';
import { mondayOf, planProblems, slotOf, type PlannedJob } from './workshop.js';

const job = (requestId: string, bay: number, start: number, length: number): PlannedJob => ({ requestId, bay, start, length });
const vehicles = new Map([['a', 'v1'], ['b', 'v2'], ['c', 'v1']]);
const said = (jobs: PlannedJob[]) => planProblems(jobs, vehicles).map((p) => `${p.field}: ${p.message}`);

describe('the rules of a week in the workshop', () => {
  it('knows the Monday of any day, and the half day a job begins', () => {
    expect(mondayOf('2026-12-23')).toBe('2026-12-21');
    expect(mondayOf('2026-12-21')).toBe('2026-12-21');
    expect(mondayOf('2026-12-27')).toBe('2026-12-21');
    expect(mondayOf('nope')).toBeUndefined();
    expect(mondayOf('2026-02-31')).toBeUndefined();
    expect(slotOf('2026-12-21', 'morning')).toBe(0);
    expect(slotOf('2026-12-25', 'afternoon')).toBe(9);
    expect(slotOf('2026-12-26', 'morning')).toBeUndefined();
  });
  it('lets jobs follow each other in a bay, and side by side in different bays', () => {
    expect(said([job('a', 1, 0, 2), job('b', 1, 2, 3), job('c', 2, 4, 1)])).toEqual([]);
  });
  it('refuses two jobs in one bay at once, and one vehicle in two places at once', () => {
    expect(said([job('a', 1, 0, 3), job('b', 1, 2, 2)])).toEqual(['b: Bay 1 already has a job at that time.']);
    expect(said([job('a', 1, 0, 3), job('c', 2, 2, 2)])).toEqual(['c: That vehicle is in another bay at that time.']);
  });
  it('refuses a job outside the week or the bays, one planned twice, and one that is not there', () => {
    expect(said([job('a', 1, 8, 3)])).toEqual(['a: The job does not fit in the week.']);
    expect(said([job('a', 1, -1, 1)])).toHaveLength(1);
    expect(said([job('a', 1, 0.5, 1)])).toHaveLength(1);
    expect(said([job('a', 4, 0, 1)])).toEqual(['a: There is no such bay.']);
    expect(said([job('a', 1, 0, 1), job('a', 2, 5, 1)])).toEqual(['a: That job is planned twice.']);
    expect(said([job('zzz', 1, 0, 1)])).toEqual(['zzz: That request is not one of yours, or it is done.']);
  });
});
