/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { bindPath, setField, type State } from '@garage/renderer';
import { readState } from '@garage/screen-schema';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text as RNText, View } from 'react-native';
import { useEnv } from '../env';
import { s, TINT, type P } from '../shared';
import { PlaceMap } from './PlaceMap';
import type { Place, Row } from './places';

type Found = { state: 'loading' } | { state: 'ready'; rows: Row[]; notice: boolean } | { state: 'failed' };
const far = (a: Place, b: Place) => Math.abs(a.lat - b.lat) > 0.005 || Math.abs(a.lng - b.lng) > 0.005;
const Press = ({ label, onPress, off = false }: { label: string; onPress: () => void; off?: boolean }) => (
  <Pressable accessibilityRole="button" accessibilityState={{ disabled: off }} disabled={off} onPress={onPress} style={[s.button, { borderWidth: 1, borderColor: COLORS.accent, backgroundColor: COLORS.surface, opacity: off ? 0.5 : 1 }]}><RNText style={{ color: COLORS.accent, fontWeight: '600', fontSize: 16 }}>{label}</RNText></Pressable>
);

/** The phone's MapPicker. The same rules as the website's; the map and where a person is come from the phone. */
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

  const typed = at('label');
  const label = useRef(typed);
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
  useEffect(() => {
    if (!fill.label || typed === label.current) return;
    label.current = typed;
    if (!field?.value) return;
    field.set('');
    for (const key of ['lat', 'lng']) { const path = bindPath(fill[key]); if (path) store.set(path, null); }
  });

  const locate = async () => {
    setNote('Finding where you are…');
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) return setNote('The app may not see where you are. Move the map instead.');
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const here = { lat: coords.latitude, lng: coords.longitude };
      setNote('');
      setCenter(here);
      setView(here);
      void search(here);
    } catch {
      setNote('We could not find where you are. Move the map instead.');
    }
  };
  const rows = found.state === 'ready' ? found.rows : [];
  const chosen = String(field?.value ?? '');
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Press label="Use where I am" onPress={() => void locate()} /><Press label="Search this area" off={!far(view, searched)} onPress={() => void search(view)} /></View>
      <RNText style={s.muted} accessibilityLiveRegion="polite">{note || (found.state === 'loading' ? 'Looking…' : found.state === 'ready' ? `${rows.length} found here.` : '')}</RNText>
      {found.state === 'ready' && found.notice ? <RNText style={[s.body, { backgroundColor: TINT.warning, padding: 12, fontSize: 14 }]}>{props.notice.words}</RNText> : null}
      {found.state === 'failed' ? <View style={{ backgroundColor: TINT.warning, padding: 12, gap: 8 }} accessibilityRole="alert"><RNText style={s.body}>The places could not be loaded.</RNText><Press label="Try again" onPress={() => void search(searched)} /></View> : null}
      <PlaceMap label={props.label} center={center} places={rows} chosen={chosen} tiles={env.mapTiles} onPick={pick} onMove={setView} />
      <ScrollView nestedScrollEnabled style={[s.card, { padding: 0, maxHeight: 280 }]} accessibilityRole="radiogroup" accessibilityLabel={`${props.label}, nearest first`}>
        {found.state === 'ready' && rows.length === 0 ? <RNText style={[s.muted, { padding: 12 }]}>{props.empty ?? 'Nothing here. Move the map and search again.'}</RNText> : null}
        {rows.map((row) => (
          <Pressable key={row.id} accessibilityRole="radio" accessibilityLabel={row.label} accessibilityState={{ checked: row.id === chosen }} onPress={() => pick(row)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, padding: 12, borderBottomWidth: 1, borderColor: COLORS.line, backgroundColor: row.id === chosen ? COLORS.infoTint : COLORS.surface }}>
            <View style={{ flex: 1 }}><RNText style={[s.body, row.id === chosen && { fontWeight: '600' }]}>{row.label}</RNText>{row.detail ? <RNText style={s.muted}>{row.detail}</RNText> : null}</View>
            {typeof row.miles === 'number' ? <RNText style={s.muted}>{row.miles.toFixed(1)} mi</RNText> : null}
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
