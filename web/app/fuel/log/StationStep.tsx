'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { callGateway } from '../../../src/callGateway';
import { STATIONS, type Station } from './queries';
import { StationMap, type Place } from './StationMap';
import type { Values } from './wizard';

const MILES = 3;
type Found = { state: 'loading' } | { state: 'ready'; rows: Station[]; recorded: boolean } | { state: 'failed' };
const far = (a: Place, b: Place) => Math.abs(a.lat - b.lat) > 0.005 || Math.abs(a.lng - b.lng) > 0.005;

/** Step 2: pick a station on the map or in the list. The box for a name is the wizard's, under this. */
export function StationStep({ values, start, tiles, onStation, button }: { values: Values; start: Place; tiles: string; onStation: (s: Station) => void; button: string }) {
  const [center, setCenter] = useState<Place>(values.lat !== undefined && values.lng !== undefined ? { lat: values.lat, lng: values.lng } : start);
  const [view, setView] = useState(center);
  const [searched, setSearched] = useState(center);
  const [found, setFound] = useState<Found>({ state: 'loading' });
  const [note, setNote] = useState('');
  const turn = useRef(0);

  const search = useCallback(async (at: Place) => {
    const mine = ++turn.current;
    setSearched(at);
    setFound({ state: 'loading' });
    const { data } = await callGateway<{ fuelStations: { recorded: boolean; rows: Station[] } | null }>(STATIONS, { ...at, miles: MILES });
    // Two searches can come back in the other order. Only the newest counts.
    if (mine !== turn.current) return;
    setFound(data?.fuelStations ? { state: 'ready', ...data.fuelStations } : { state: 'failed' });
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void search(center); }, [search]);

  const locate = () => {
    if (!navigator.geolocation) return setNote('This browser cannot say where you are. Move the map instead.');
    setNote('Finding where you are…');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { const at = { lat: coords.latitude, lng: coords.longitude }; setNote(''); setCenter(at); setView(at); void search(at); },
      () => setNote('We could not find where you are. Move the map instead.'),
      { timeout: 8000, maximumAge: 60_000 },
    );
  };

  const rows = found.state === 'ready' ? found.rows : [];
  return (
    <div className="flex flex-col gap-md">
      <div className="flex flex-wrap items-center gap-sm">
        <button type="button" onClick={locate} className={button}>Use where I am</button>
        <button type="button" onClick={() => void search(view)} disabled={!far(view, searched)} className={`${button} disabled:cursor-default disabled:opacity-50`}>Search this area</button>
        <p role="status" className="text-sm text-muted">{note || (found.state === 'loading' ? 'Looking for stations…' : found.state === 'ready' ? `${rows.length} station${rows.length === 1 ? '' : 's'} within ${MILES} miles` : '')}</p>
      </div>
      {found.state === 'ready' && found.recorded ? <p className="rounded-sm border-l-4 border-warning bg-warning-tint p-sm text-sm">OpenStreetMap is not answering, so these are stations we saved earlier. Some places have none. <button type="button" onClick={() => void search(view)} className="cursor-pointer font-semibold underline">Try again</button></p> : null}
      {found.state === 'failed' ? <p role="alert" className="rounded-sm border-l-4 border-warning bg-warning-tint p-sm text-sm">The stations could not be loaded. <button type="button" onClick={() => void search(view)} className="cursor-pointer font-semibold underline">Try again</button>, or type the name below.</p> : null}
      <div className="grid gap-md md:grid-cols-[3fr_2fr]">
        <StationMap center={center} stations={rows} chosen={values.stationId} tiles={tiles} onPick={onStation} onMove={setView} />
        <fieldset className="flex max-h-80 min-w-0 flex-col overflow-y-auto rounded-sm border border-line md:max-h-[28rem]" aria-busy={found.state === 'loading'}>
          <legend className="sr-only">Stations, nearest first</legend>
          {found.state === 'ready' && rows.length === 0 ? <p className="p-md text-muted">No stations here. Move the map and search again, or type the name below.</p> : null}
          {rows.map((s) => (
            <label key={s.id} className="flex min-h-11 shrink-0 cursor-pointer items-center gap-sm border-b border-line p-sm has-checked:bg-blush has-checked:font-semibold">
              <input type="radio" name="station" checked={s.id === values.stationId} onChange={() => onStation(s)} className="size-5 shrink-0 accent-accent" />
              <span className="min-w-0 flex-1">{s.name}{s.address ? <span className="block text-sm font-normal text-muted">{s.address}</span> : null}</span>
              <span className="text-sm font-normal text-muted">{s.miles.toFixed(1)} mi</span>
            </label>
          ))}
        </fieldset>
      </div>
    </div>
  );
}
