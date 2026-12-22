import { describe, expect, it } from 'vitest';
import { milesBetween, odometerProblem, readLog, summarize, totalOf, type FuelLog } from './rules.js';

const TODAY = new Date('2026-12-22T12:00:00Z');
const good = { vehicleId: 'v1', stationName: 'Shell', filledOn: '2026-12-20', odometer: 98_210, gallons: 12.5, pricePerGallon: 3.199, grade: 'regular', full: true };
const fieldsOf = (body: Record<string, unknown>) => readLog(body, TODAY).problems.map((p) => p.field);
const log = (filledOn: string, odometer: number, gallons = 10, full = true) => ({ id: filledOn, filledOn, odometer, gallons, full, total: gallons * 3 }) as FuelLog;

describe('what a fill-up must say', () => {
  it('takes a good one', () => expect(readLog(good, TODAY)).toMatchObject({ problems: [], log: { odometer: 98_210, full: true } }));
  it('names every field that is missing at once', () => expect(fieldsOf({})).toEqual(['vehicleId', 'stationName', 'filledOn', 'odometer', 'gallons', 'pricePerGallon', 'grade']));
  it.each([
    ['filledOn', '2026-12-24'], ['filledOn', '2025-01-01'], ['filledOn', '2026-02-30'], ['odometer', 12.5], ['odometer', -1], ['odometer', '98210'],
    ['gallons', 0], ['gallons', 301], ['gallons', Number.NaN], ['pricePerGallon', 319], ['grade', 'rocket'],
  ])('refuses %s = %s', (field, value) => expect(fieldsOf({ ...good, [field]: value })).toEqual([field]));
  it('takes tomorrow, which it already is for some people', () => expect(fieldsOf({ ...good, filledOn: '2026-12-23' })).toEqual([]));
  it('refuses a place that is not on the earth', () => expect(fieldsOf({ ...good, lat: 95, lng: 0 })).toEqual(['stationName']));
});

describe('the odometer', () => {
  const others = [log('2026-12-01', 1000), log('2026-12-10', 1300)];
  it('must not be lower than the fill-up before', () => expect(odometerProblem({ filledOn: '2026-12-12', odometer: 1299 }, others)?.message).toContain('1,300 miles on 2026-12-10'));
  it('must not be higher than the fill-up after', () => expect(odometerProblem({ filledOn: '2026-12-05', odometer: 1301 }, others)?.message).toContain('higher'));
  it('may sit between them, or be the first', () => {
    expect(odometerProblem({ filledOn: '2026-12-05', odometer: 1100 }, others)).toBeUndefined();
    expect(odometerProblem({ filledOn: '2026-12-05', odometer: 5 }, [])).toBeUndefined();
  });
});

describe('the totals', () => {
  it('rounds money to whole cents', () => expect(totalOf(12.5, 3.199)).toBe(39.99));
  it('works out miles per gallon from full tank to full tank, counting a part fill between them', () => {
    expect(summarize([log('a', 1000, 12), log('b', 1100, 5, false), log('c', 1300, 10)]).milesPerGallon).toBe(20);
  });
  it('gives no miles per gallon with fewer than two full tanks', () => {
    expect(summarize([log('a', 1000), log('b', 1200, 10, false)]).milesPerGallon).toBeNull();
    expect(summarize([])).toEqual({ fills: 0, gallons: 0, spent: 0, milesPerGallon: null, lastOdometer: null });
  });
  it('measures miles on the earth', () => expect(milesBetween({ lat: 30.2672, lng: -97.7431 }, { lat: 29.4241, lng: -98.4936 })).toBeCloseTo(73.6, 0));
});
