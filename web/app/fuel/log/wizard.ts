import type { Draft, Station } from './queries';

// The steps and their rules, with no React in them, so they can be tested on their own. The rules here only save a
// round trip: the fuel service checks everything again, and knows things this page does not (the other fill-ups).

export const STEPS = ['Vehicle', 'Station', 'Fill-up', 'Check'] as const;
export const LAST = STEPS.length - 1;
export const GRADES = ['regular', 'midgrade', 'premium', 'diesel'] as const;

/** Number boxes are kept as typed. They become numbers when they are sent. */
export interface Values { vehicleId: string; stationId: string; stationName: string; lat?: number | undefined; lng?: number | undefined; filledOn: string; odometer: string; gallons: string; pricePerGallon: string; grade: string; full: boolean }
export type Problems = Record<string, string>;
export interface State { step: number; values: Values; problems: Problems }
export type Action =
  | { type: 'set'; values: Partial<Values> }
  | { type: 'station'; station: Station }
  | { type: 'next' }
  | { type: 'go'; step: number }
  | { type: 'refused'; problems: { field: string; message: string }[] }
  | { type: 'start'; state: State };

const FIELDS: (keyof Values)[][] = [['vehicleId'], ['stationName'], ['filledOn', 'odometer', 'gallons', 'pricePerGallon', 'grade'], []];
export const stepOf = (field: string) => { const i = FIELDS.findIndex((f) => (f as string[]).includes(field)); return i < 0 ? LAST : i; };

export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
export const empty = (vehicleId = ''): State => ({ step: 0, problems: {}, values: { vehicleId, stationId: '', stationName: '', filledOn: today(), odometer: '', gallons: '', pricePerGallon: '', grade: 'regular', full: true } });

const number = (typed: string) => (/^\d+(\.\d+)?$/.test(typed.trim().replaceAll(',', '')) ? Number(typed.trim().replaceAll(',', '')) : NaN);
export const cost = (v: Values) => { const c = number(v.gallons) * number(v.pricePerGallon); return Number.isFinite(c) ? Math.round(c * 100) / 100 : undefined; };

export function check(step: number, v: Values): Problems {
  const p: Problems = {};
  if (step === 0 && !v.vehicleId) p.vehicleId = 'Choose the vehicle you filled up.';
  if (step === 1 && v.stationName.trim().length < 2) p.stationName = 'Pick a station on the map or in the list, or type its name.';
  if (step === 2) {
    if (!v.filledOn) p.filledOn = 'Pick the day you filled up.';
    if (!Number.isInteger(number(v.odometer)) || number(v.odometer) < 1) p.odometer = 'Read the miles off the dashboard, as a whole number.';
    if (!(number(v.gallons) > 0)) p.gallons = 'Enter the gallons on the receipt.';
    if (!(number(v.pricePerGallon) > 0)) p.pricePerGallon = 'Enter the price of one gallon, such as 3.19.';
  }
  return p;
}

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case 'set': {
      // What is being corrected stops being a problem.
      const problems = Object.fromEntries(Object.entries(state.problems).filter(([field]) => !(field in action.values)));
      // A name typed by hand is no longer the station picked on the map.
      const typed = 'stationName' in action.values ? { stationId: '', lat: undefined, lng: undefined } : {};
      return { ...state, problems, values: { ...state.values, ...typed, ...action.values } };
    }
    case 'station': {
      const { stationName: _gone, ...problems } = state.problems;
      const { id, name, lat, lng } = action.station;
      return { ...state, problems, values: { ...state.values, stationId: id, stationName: name, lat, lng } };
    }
    case 'next': {
      const problems = check(state.step, state.values);
      return Object.keys(problems).length > 0 ? { ...state, problems } : { ...state, problems: {}, step: Math.min(state.step + 1, LAST) };
    }
    // Back to any step already passed; forward only through "next", which checks.
    case 'go': return action.step < state.step && action.step >= 0 ? { ...state, problems: {}, step: action.step } : state;
    // The service said no: go to the first step that has something to correct.
    case 'refused': {
      const problems = Object.fromEntries(action.problems.map((p) => [p.field, p.message]));
      return { ...state, problems, step: Math.min(...action.problems.map((p) => stepOf(p.field)), LAST) };
    }
    case 'start': return action.state;
  }
}

const orNothing = <T,>(v: T) => (v === '' ? undefined : v);
/** What is sent to be saved. */
export const toInput = (v: Values) => ({
  vehicleId: v.vehicleId, stationId: orNothing(v.stationId), stationName: v.stationName.trim(), lat: v.lat, lng: v.lng, filledOn: v.filledOn,
  odometer: number(v.odometer), gallons: number(v.gallons), pricePerGallon: number(v.pricePerGallon), grade: v.grade, full: v.full,
});
/** What is kept to finish later: everything as typed. */
export const toDraft = ({ step, values: v }: State) => ({ ...v, step, vehicleId: orNothing(v.vehicleId), stationId: orNothing(v.stationId) });

/** A draft opens on its step, or on an earlier one that is not right: a vehicle may be gone since. */
export function fromDraft(draft: Draft, vehicleIds: string[]): State {
  const base = empty();
  const values: Values = {
    ...base.values, stationId: draft.stationId ?? '', stationName: draft.stationName ?? '', lat: draft.lat ?? undefined, lng: draft.lng ?? undefined,
    vehicleId: draft.vehicleId && vehicleIds.includes(draft.vehicleId) ? draft.vehicleId : '',
    filledOn: draft.filledOn || base.values.filledOn, odometer: draft.odometer ?? '', gallons: draft.gallons ?? '', pricePerGallon: draft.pricePerGallon ?? '',
    grade: draft.grade ?? 'regular', full: draft.full ?? true,
  };
  let step = 0;
  while (step < Math.min(draft.step ?? 0, LAST) && Object.keys(check(step, values)).length === 0) step += 1;
  return { step, values, problems: {} };
}
