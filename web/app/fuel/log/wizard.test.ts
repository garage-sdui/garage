import { describe, expect, it } from 'vitest';
import type { Draft } from './queries';
import { check, cost, empty, fromDraft, LAST, reduce, toDraft, toInput, today, type State } from './wizard';

const station = { id: 'node/1', name: 'Shell', address: null, lat: 30, lng: -97, miles: 1 };
const filled = (step = LAST): State => ({ step, problems: {}, values: { ...empty('v1').values, stationId: 'node/1', stationName: 'Shell', lat: 30, lng: -97, filledOn: '2026-12-20', odometer: '98,210', gallons: '12.5', pricePerGallon: '3.199' } });

describe('going through the steps', () => {
  it('stays on a step that is not right, and says why', () => {
    const stuck = reduce(empty(), { type: 'next' });
    expect(stuck).toMatchObject({ step: 0, problems: { vehicleId: expect.any(String) } });
  });
  it('goes on when it is right, and never past the last one', () => {
    expect(reduce(empty('v1'), { type: 'next' }).step).toBe(1);
    expect(reduce(filled(), { type: 'next' }).step).toBe(LAST);
  });
  it('goes back freely and keeps what was typed, but cannot jump ahead of a check', () => {
    expect(reduce(filled(), { type: 'go', step: 0 })).toMatchObject({ step: 0, values: { odometer: '98,210' } });
    expect(reduce(empty('v1'), { type: 'go', step: 3 }).step).toBe(0);
  });
  it('drops a problem once its field is changed, and only that one', () => {
    const s = reduce({ ...filled(2), problems: { odometer: 'x', gallons: 'y' } }, { type: 'set', values: { odometer: '1' } });
    expect(s.problems).toEqual({ gallons: 'y' });
  });
  it.each(['abc', '', '-1', '1e9', '12.5'])('does not take %j as an odometer', (odometer) => expect(check(2, { ...filled().values, odometer })).toHaveProperty('odometer'));
});

describe('the station', () => {
  it('comes from the map with its place', () => expect(reduce(empty('v1'), { type: 'station', station }).values).toMatchObject({ stationId: 'node/1', stationName: 'Shell', lat: 30 }));
  it('loses that place when a name is typed instead', () => {
    const v = reduce(filled(1), { type: 'set', values: { stationName: 'Corner garage' } }).values;
    expect(v).toMatchObject({ stationId: '', stationName: 'Corner garage' });
    expect([v.lat, v.lng]).toEqual([undefined, undefined]);
  });
});

describe('what the service answers', () => {
  it('takes the person to the first step with a problem', () => {
    const s = reduce(filled(), { type: 'refused', problems: [{ field: 'odometer', message: 'Lower than before.' }, { field: 'stationName', message: 'Unknown.' }] });
    expect(s).toMatchObject({ step: 1, problems: { odometer: 'Lower than before.', stationName: 'Unknown.' } });
  });
  it('stays on the last step for a problem that belongs to no field', () => expect(reduce(filled(), { type: 'refused', problems: [{ field: '_', message: 'No.' }] }).step).toBe(LAST));
});

describe('what is sent', () => {
  it('is numbers, with the commas gone', () => expect(toInput(filled().values)).toMatchObject({ odometer: 98_210, gallons: 12.5, pricePerGallon: 3.199, stationId: 'node/1' }));
  it('shows the cost before it is sent', () => { expect(cost(filled().values)).toBe(39.99); expect(cost(empty().values)).toBeUndefined(); });
  it('is the local day, not the day in London', () => expect(today(new Date(2026, 11, 3, 23, 30))).toBe('2026-12-03'));
});

describe('a draft', () => {
  it('comes back as it was left', () => {
    const left = filled(2);
    expect(fromDraft(toDraft(left) as unknown as Draft, ['v1'])).toEqual(left);
  });
  it('opens on the vehicle when that one is gone, keeping the rest', () => expect(fromDraft(toDraft(filled()) as unknown as Draft, ['v2'])).toMatchObject({ step: 0, values: { vehicleId: '', gallons: '12.5' } }));
});
