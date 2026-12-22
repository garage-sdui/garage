import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { milesBetween, type Station } from './rules.js';
import { keepStations, keptStations } from './store.js';

/**
 * Fuel stations near a place, from OpenStreetMap through the free Overpass service. Only the place is sent: nothing
 * about the person or their business. An area is asked once and kept (store.ts). When the service does not answer,
 * recorded real stations are used and the answer says so; they cover central Austin, where the made-up businesses are.
 */
const OVERPASS = process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter';
const MOST = 60;
/** How long a search waits for the outside service. The graph gives this service four seconds. */
const PATIENCE = Number(process.env.STATIONS_PATIENCE_MS ?? 3000);
const recorded = JSON.parse(readFileSync(join(process.cwd(), 'service', 'fixtures', 'stations.json'), 'utf8')) as Station[];
/** After a failure the outside service is left alone for a minute, so every map does not wait for it in turn. */
let restUntil = 0;

interface Element { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }
export function fromOverpass(elements: Element[]): Station[] {
  return once(elements.flatMap((e) => {
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    if (lat === undefined || lng === undefined) return [];
    const t = e.tags ?? {};
    const address = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
    return [{ id: `${e.type}/${e.id}`, name: (t.name ?? t.brand ?? t.operator ?? 'Fuel station').slice(0, 80), address: address ? address.slice(0, 120) : null, lat, lng }];
  }));
}
/** One station is often in the map twice, as a point and as a building. The same name within 100 yards is one; the one with an address is kept. */
export function once(stations: Station[]): Station[] {
  const kept: Station[] = [];
  for (const s of [...stations].sort((a, b) => Number(!a.address) - Number(!b.address))) {
    if (!kept.some((k) => k.name.toLowerCase() === s.name.toLowerCase() && milesBetween(k, s) < 0.057)) kept.push(s);
  }
  return kept;
}

async function ask(lat: number, lng: number, meters: number): Promise<Station[]> {
  const query = `[out:json][timeout:15];nwr["amenity"="fuel"](around:${meters},${lat},${lng});out center tags 200;`;
  const response = await fetch(OVERPASS, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'fuel-station-demo/1.0' }, body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Overpass answered ${response.status}`);
  const body = (await response.json()) as { elements?: Element[]; remark?: string };
  // A query it gave up on still answers 200, with a remark and part of the rows.
  if (body.remark || !body.elements) throw new Error(body.remark ?? 'Overpass sent no rows');
  return fromOverpass(body.elements);
}

const wait = (ms: number) => new Promise<undefined>((r) => setTimeout(() => r(undefined), ms));
/** Areas being asked for now, so two people looking at one place ask once. */
const asking = new Map<string, Promise<Station[] | undefined>>();
/** Asks for an area and keeps the answer, however late it comes. It never throws. */
function fetchArea(area: string, lat: number, lng: number, meters: number): Promise<Station[] | undefined> {
  const already = asking.get(area);
  if (already) return already;
  const began = Date.now();
  const job = ask(lat, lng, meters)
    // The free service is often full for a moment and says so at once. Then it is asked a second time.
    .catch(async (error) => { if (Date.now() - began > 1200) throw error; await wait(600); return ask(lat, lng, meters); })
    .then(async (found) => { await keepStations(area, found); return found; })
    .catch((error) => {
      restUntil = Date.now() + 60_000;
      console.warn(JSON.stringify({ level: 'warn', service: 'fuel-service', message: 'stations: using the recorded ones', error: error instanceof Error ? error.message : String(error) }));
      return undefined;
    })
    .finally(() => asking.delete(area));
  asking.set(area, job);
  return job;
}

export async function stationsNear(lat: number, lng: number, miles: number): Promise<{ rows: (Station & { miles: number })[]; recorded: boolean }> {
  // About half a mile: maps that are nearly in the same place share one answer. The circle asked for is that much wider.
  const grid = (n: number) => Math.round(n * 100) / 100;
  const area = `${grid(lat)},${grid(lng)},${miles}`;
  let found = await keptStations(area);
  // The person waits three seconds at most. A later answer is kept for the next time someone looks here.
  if (!found && process.env.STATIONS_OFFLINE !== '1' && Date.now() > restUntil) found = await Promise.race([fetchArea(area, grid(lat), grid(lng), Math.round((miles + 0.6) * 1609)), wait(PATIENCE)]);
  const rows = (found ?? recorded).map((s) => ({ ...s, miles: Math.round(milesBetween({ lat, lng }, s) * 10) / 10 })).filter((s) => s.miles <= miles).sort((a, b) => a.miles - b.miles).slice(0, MOST);
  return { rows, recorded: !found };
}
