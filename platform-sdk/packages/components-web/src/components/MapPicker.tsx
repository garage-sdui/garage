'use client';
import { bindPath, setField, type State } from '@garage/renderer';
import { readState } from '@garage/screen-schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useEnv } from '../env.js';
import type { P } from '../shared.js';
import { PlaceMap, type Place, type Row } from './PlaceMap.js';

const BUTTON = 'inline-flex min-h-11 cursor-pointer items-center rounded-full border border-accent bg-surface px-lg font-semibold text-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50';
type Found = { state: 'loading' } | { state: 'ready'; rows: Row[]; notice: boolean } | { state: 'failed' };
const far = (a: Place, b: Place) => Math.abs(a.lat - b.lat) > 0.005 || Math.abs(a.lng - b.lng) > 0.005;

/** Pick a place on a map or in the list beside it. The places come from one of the screen's lookups, asked again as the map moves. */
export function MapPicker({ props, field, self }: P) {
  const env = useEnv();
  const { store, state } = self;
  const fill = (self.raw.fill ?? {}) as Record<string, unknown>;
  const at = (key: string) => { const path = bindPath(fill[key]); return path ? readState(state, path) : undefined; };
  const [start] = useState<Place>(() => (typeof at('lat') === 'number' && typeof at('lng') === 'number' ? { lat: at('lat') as number, lng: at('lng') as number } : props.start));
  const [center, setCenter] = useState(start);
  const [view, setView] = useState(start);
  const [searched, setSearched] = useState(start);
  const [found, setFound] = useState<Found>({ state: 'loading' });
  const [note, setNote] = useState('');
  const turn = useRef(0);
  const { lookup } = env;

  const search = useCallback(async (place: Place) => {
    const mine = ++turn.current;
    setSearched(place);
    setFound({ state: 'loading' });
    const answer = await lookup(props.lookup, { lat: place.lat, lng: place.lng });
    // Two searches can come back in the other order. Only the newest counts.
    if (mine !== turn.current) return;
    const rows = answer && readState(answer, props.rows);
    setFound(Array.isArray(rows) ? { state: 'ready', rows: rows as Row[], notice: Boolean(props.notice && readState(answer as State, props.notice.path)) } : { state: 'failed' });
  }, [lookup, props.lookup, props.rows, props.notice]);
  const first = useRef(search);
  useEffect(() => { void first.current(start); }, [start]);

  const pick = (row: Row) => {
    field?.set(row.id);
    for (const key of ['label', 'lat', 'lng'] as const) {
      const path = bindPath(fill[key]);
      const name = path && Object.values(self.elements).find((e) => bindPath(e.props.value) === path)?.props.name;
      if (path) setField(store, path, name as string | undefined, row[key]);
    }
    label.current = row.label;
  };
  // A name typed by hand is no longer the place picked on the map.
  const typed = at('label');
  const label = useRef(typed);
  useEffect(() => {
    if (!fill.label || typed === label.current) return;
    label.current = typed;
    if (!field?.value) return;
    field.set('');
    for (const key of ['lat', 'lng']) { const path = bindPath(fill[key]); if (path) store.set(path, null); }
  });

  const locate = () => {
    if (!navigator.geolocation) return setNote('This browser cannot say where you are. Move the map instead.');
    setNote('Finding where you are…');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { const here = { lat: coords.latitude, lng: coords.longitude }; setNote(''); setCenter(here); setView(here); void search(here); },
      () => setNote('We could not find where you are. Move the map instead.'),
      { timeout: 8000, maximumAge: 60_000 },
    );
  };
  const rows = found.state === 'ready' ? found.rows : [];
  const chosen = String(field?.value ?? '');
  return (
    <div className="flex flex-col gap-md">
      <div className="flex flex-wrap items-center gap-sm">
        <button type="button" onClick={locate} className={BUTTON}>Use where I am</button>
        <button type="button" onClick={() => void search(view)} disabled={!far(view, searched)} className={BUTTON}>Search this area</button>
        <p role="status" className="text-sm text-muted">{note || (found.state === 'loading' ? 'Looking…' : found.state === 'ready' ? `${rows.length} found here.` : '')}</p>
      </div>
      {found.state === 'ready' && found.notice ? <p className="rounded-sm border-l-4 border-warning bg-warning-tint p-sm text-sm">{props.notice.words}</p> : null}
      {found.state === 'failed' ? <p role="alert" className="rounded-sm border-l-4 border-warning bg-warning-tint p-sm text-sm">The places could not be loaded. <button type="button" onClick={() => void search(searched)} className="min-h-6 cursor-pointer font-semibold underline">Try again</button></p> : null}
      <div className="grid gap-md md:grid-cols-[3fr_2fr]">
        <PlaceMap label={props.label} center={center} places={rows} chosen={chosen} tiles={env.mapTiles} onPick={pick} onMove={setView} />
        <fieldset className="flex max-h-80 min-w-0 flex-col overflow-y-auto rounded-sm border border-line md:max-h-[28rem]" aria-busy={found.state === 'loading'}>
          <legend className="sr-only">{props.label}, nearest first</legend>
          {found.state === 'ready' && rows.length === 0 ? <p className="p-md text-muted">{props.empty ?? 'Nothing here. Move the map and search again.'}</p> : null}
          {rows.map((row) => (
            <label key={row.id} className="flex min-h-11 shrink-0 cursor-pointer items-center gap-sm border-b border-line p-sm has-checked:bg-blush has-checked:font-semibold">
              <input type="radio" name={`place-${self.id}`} checked={row.id === chosen} onChange={() => pick(row)} className="size-5 shrink-0 accent-accent" />
              <span className="min-w-0 flex-1">{row.label}{row.detail ? <span className="block text-sm font-normal text-muted">{row.detail}</span> : null}</span>
              {typeof row.miles === 'number' ? <span className="text-sm font-normal text-muted">{row.miles.toFixed(1)} mi</span> : null}
            </label>
          ))}
        </fieldset>
      </div>
    </div>
  );
}
