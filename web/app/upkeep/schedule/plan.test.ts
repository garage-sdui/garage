import { describe, expect, it } from 'vitest';
import { firstFree, inside, mondayOf, place, remember, same, spoken, takeOff, toSave, type Card, type History, type Job, type Plan } from './plan';

const card = (id: string, vehicleId = id, length = 2): Card => ({ id, title: id, vehicleId, vehicle: `Car ${vehicleId}`, length });
const job = (id: string, bay: number, start: number, length = 2, vehicleId = id): Job => ({ ...card(id, vehicleId, length), bay, start });
const plan = (jobs: Job[], waiting: Card[] = []): Plan => ({ jobs, waiting });
const at = (p: Plan) => Object.fromEntries(p.jobs.map((j) => [j.id, [j.bay, j.start, j.length]]));

describe('putting a job in the week', () => {
  it('takes it from the waiting list to an empty place', () => {
    const out = place(plan([], [card('a'), card('b')]), 'a', { bay: 2, start: 3, length: 2 });
    expect(at(out.plan)).toEqual({ a: [2, 3, 2] });
    expect(out.plan.waiting.map((c) => c.id)).toEqual(['b']);
    expect(out).toMatchObject({ moved: [] });
    expect(out.problem).toBeUndefined();
  });
  it('moves what it lands on along behind it, and pushes only what is in the way', () => {
    const before = plan([job('a', 1, 0), job('b', 1, 2), job('c', 1, 7), job('x', 2, 0)]);
    const out = place(before, 'x', { bay: 1, start: 1, length: 2 });
    expect(at(out.plan)).toEqual({ x: [1, 1, 2], a: [1, 3, 2], b: [1, 5, 2], c: [1, 7, 2] });
    expect(out.moved).toEqual(['a', 'b']);
    expect(at(before)).toMatchObject({ a: [1, 0, 2] });
  });
  it('pushes the next jobs when one is stretched', () => {
    const out = place(plan([job('a', 1, 0), job('b', 1, 2)]), 'a', { bay: 1, start: 0, length: 5 });
    expect(at(out.plan)).toEqual({ a: [1, 0, 5], b: [1, 5, 2] });
  });
  it('says so when the jobs after it no longer fit in the week', () => {
    expect(place(plan([job('a', 1, 0, 6), job('b', 1, 6, 4)], [card('c')]), 'c', { bay: 1, start: 0, length: 2 }).problem).toBe('No room in Bay 1 for the jobs after it.');
  });
  it('says so when the vehicle would be in two bays at once, also through a push', () => {
    const p = plan([job('a', 1, 0, 2, 'v1')], [card('b', 'v1')]);
    expect(place(p, 'b', { bay: 2, start: 1, length: 2 })).toMatchObject({ clash: 'a', problem: 'The Car v1 is in Bay 1 then.' });
    expect(place(p, 'b', { bay: 2, start: 2, length: 2 }).problem).toBeUndefined();
    const chain = plan([job('a', 1, 0, 2, 'v1'), job('b', 2, 2, 2, 'v1')], [card('c', 'v2')]);
    expect(place(chain, 'c', { bay: 1, start: 0, length: 2 }).problem).toMatch(/v1/);
  });
  it('keeps a place inside the week and the bays', () => {
    expect(inside({ bay: 9, start: 12, length: 3 }, 3)).toEqual({ bay: 3, start: 7, length: 3 });
    expect(inside({ bay: 0, start: -4, length: 0 }, 3)).toEqual({ bay: 1, start: 0, length: 1 });
  });
  it('finds the first free place that moves nothing', () => {
    expect(firstFree(plan([job('a', 1, 0), job('b', 2, 0), job('c', 3, 0)], [card('d')]), card('d'), 3)).toEqual({ bay: 1, start: 2, length: 2 });
    expect(firstFree(plan([job('a', 1, 0, 2, 'v1')], [card('d', 'v1')]), card('d', 'v1'), 3)).toEqual({ bay: 1, start: 2, length: 2 });
  });
  it('takes a job off, and it waits again', () => {
    const out = takeOff(plan([job('a', 1, 0)]), 'a');
    expect(out).toEqual({ jobs: [], waiting: [card('a')] });
  });
});

describe('undo and redo', () => {
  const start: History = { past: [], now: plan([job('a', 1, 0)]), future: [] };
  const [two, three] = [plan([job('a', 1, 2)]), plan([job('a', 1, 4)])];
  it('go back and forth, and a new change ends the way forward', () => {
    let h = remember(remember(start, { type: 'change', plan: two }), { type: 'change', plan: three });
    h = remember(h, { type: 'undo' });
    expect(h.now).toBe(two);
    expect(remember(h, { type: 'redo' }).now).toBe(three);
    expect(remember(h, { type: 'change', plan: start.now }).future).toEqual([]);
    expect(remember(start, { type: 'undo' })).toBe(start);
  });
  it('do not count a job put back where it was', () => {
    expect(remember(start, { type: 'change', plan: plan([job('a', 1, 0)]) })).toBe(start);
    expect(same(two, three)).toBe(false);
  });
});

describe('words and what is sent', () => {
  it('names the week and the place', () => {
    expect(mondayOf('2026-12-27')).toBe('2026-12-21');
    expect(spoken('2026-12-21', { bay: 2, start: 3, length: 1 }, 'Bay 2')).toBe('Bay 2, from Tuesday, December 22 in the afternoon, 1 half day');
    expect(toSave(plan([job('a', 1, 0)]))).toEqual([{ requestId: 'a', bay: 1, start: 0, length: 2 }]);
  });
});
