/** What this team knows about filling up, with no database and no network, so it is easy to test. */
export const GRADES = ['regular', 'midgrade', 'premium', 'diesel'] as const;
export type Grade = (typeof GRADES)[number];

export interface FuelLog {
  id: string; tenant: string; vehicleId: string;
  stationId?: string; stationName: string; lat?: number; lng?: number;
  /** The day, as 2026-12-21. */
  filledOn: string;
  odometer: number; gallons: number; pricePerGallon: number; total: number;
  grade: Grade;
  /** Whether the tank was filled to the top. Only then can miles per gallon be worked out. */
  full: boolean;
  loggedBy: string;
}
export type NewLog = Omit<FuelLog, 'id' | 'tenant' | 'total' | 'loggedBy'>;
export interface Problem { field: string; message: string }

const DAY = 86_400_000;
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const between = (v: unknown, low: number, high: number): v is number => isNumber(v) && v >= low && v <= high;

/** Checks what was sent and says what is wrong, field by field, in words for the person. */
export function readLog(body: Record<string, unknown>, today = new Date()): { log?: NewLog; problems: Problem[] } {
  const problems: Problem[] = [];
  const wrong = (field: string, message: string) => void problems.push({ field, message });
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

  const vehicleId = text(body.vehicleId);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(vehicleId)) wrong('vehicleId', 'Choose the vehicle you filled up.');
  const stationName = text(body.stationName);
  if (stationName.length < 2 || stationName.length > 80) wrong('stationName', 'Pick a station on the map, or type its name.');
  const stationId = text(body.stationId);
  if (stationId && !/^[A-Za-z0-9/_-]{1,40}$/.test(stationId)) wrong('stationName', 'That station is not one we know. Pick it again.');
  const placed = body.lat !== undefined && body.lat !== null && body.lng !== undefined && body.lng !== null;
  if (placed && !(between(body.lat, -90, 90) && between(body.lng, -180, 180))) wrong('stationName', 'That place is not on the map. Pick the station again.');

  const filledOn = text(body.filledOn);
  const day = Date.parse(`${filledOn}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(filledOn) || Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== filledOn) wrong('filledOn', 'Pick the day you filled up.');
  // A day's room: it is already tomorrow for some people.
  else if (day > today.getTime() + DAY) wrong('filledOn', 'That day has not come yet.');
  else if (day < today.getTime() - 366 * DAY) wrong('filledOn', 'We keep fill-ups from the last year only.');

  if (!between(body.odometer, 1, 2_000_000) || !Number.isInteger(body.odometer)) wrong('odometer', 'Read the miles off the dashboard, as a whole number.');
  if (!between(body.gallons, 0.1, 300)) wrong('gallons', 'Enter the gallons on the receipt, up to 300.');
  if (!between(body.pricePerGallon, 0.1, 30)) wrong('pricePerGallon', 'Enter the price of one gallon, such as 3.19.');
  const grade = text(body.grade);
  if (!(GRADES as readonly string[]).includes(grade)) wrong('grade', 'Choose the kind of fuel.');
  if (problems.length > 0) return { problems };

  return {
    problems,
    log: {
      vehicleId, stationName, ...(stationId && { stationId }), ...(placed && { lat: body.lat as number, lng: body.lng as number }),
      filledOn, odometer: body.odometer as number, gallons: body.gallons as number, pricePerGallon: body.pricePerGallon as number, grade: grade as Grade, full: body.full === true,
    },
  };
}

/** Miles only go up: a fill-up must sit between the ones before and after it. */
export function odometerProblem(log: Pick<FuelLog, 'filledOn' | 'odometer'>, others: FuelLog[]): Problem | undefined {
  const words = (l: FuelLog) => `${l.odometer.toLocaleString('en-US')} miles on ${l.filledOn}`;
  const before = others.filter((l) => l.filledOn < log.filledOn).sort((a, b) => b.odometer - a.odometer)[0];
  if (before && log.odometer < before.odometer) return { field: 'odometer', message: `That is lower than the fill-up before it: ${words(before)}.` };
  const after = others.filter((l) => l.filledOn > log.filledOn).sort((a, b) => a.odometer - b.odometer)[0];
  if (after && log.odometer > after.odometer) return { field: 'odometer', message: `That is higher than the fill-up after it: ${words(after)}.` };
  return undefined;
}

/** In whole cents: 12.5 gallons at 3.199 is 39.99. */
export const totalOf = (gallons: number, pricePerGallon: number) => Math.round(gallons * pricePerGallon * 100) / 100;

export interface Summary { fills: number; gallons: number; spent: number; milesPerGallon: number | null; lastOdometer: number | null }
/**
 * Miles per gallon runs from one full tank to a later one: the fuel put in after the first full tank is what the miles
 * between them used. With fewer than two full tanks there is no honest answer, so there is none.
 */
export function summarize(logs: FuelLog[]): Summary {
  const byMiles = [...logs].sort((a, b) => a.odometer - b.odometer);
  const full = byMiles.filter((l) => l.full);
  const first = full[0];
  const last = full.at(-1);
  let milesPerGallon: number | null = null;
  if (first && last && last.odometer > first.odometer) {
    const used = byMiles.filter((l) => l.odometer > first.odometer && l.odometer <= last.odometer).reduce((sum, l) => sum + l.gallons, 0);
    milesPerGallon = Math.round(((last.odometer - first.odometer) / used) * 10) / 10;
  }
  return {
    fills: logs.length,
    gallons: Math.round(logs.reduce((sum, l) => sum + l.gallons, 0) * 100) / 100,
    spent: Math.round(logs.reduce((sum, l) => sum + l.total, 0) * 100) / 100,
    milesPerGallon,
    lastOdometer: byMiles.at(-1)?.odometer ?? null,
  };
}

export interface Station { id: string; name: string; address: string | null; lat: number; lng: number }
/** Miles between two points on the earth. */
export function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
