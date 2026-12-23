import { COLORS, RADIUS } from '@garage/design-tokens/native';
import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import type { PlaceMapProps } from './places';

/**
 * The phone's own map: Apple's on an iPhone, Google's on Android (a built Android app needs a Google Maps key).
 * The list under the map holds the same places for a screen reader. In a browser PlaceMap.web.tsx is used instead.
 */
export function PlaceMap({ label, center, places, chosen, onPick, onMove }: PlaceMapProps) {
  const map = useRef<MapView>(null);
  const first = useRef({ latitude: center.lat, longitude: center.lng, latitudeDelta: 0.06, longitudeDelta: 0.06 });
  useEffect(() => { map.current?.animateToRegion({ latitude: center.lat, longitude: center.lng, latitudeDelta: 0.06, longitudeDelta: 0.06 }, 300); }, [center.lat, center.lng]);
  return (
    <MapView ref={map} accessibilityLabel={`${label}, on a map. The list after it has the same places.`} style={st.map} initialRegion={first.current} onRegionChangeComplete={(r) => onMove({ lat: r.latitude, lng: r.longitude })}>
      {places.map((p) => <Marker key={`${p.id}${p.id === chosen ? '*' : ''}`} coordinate={{ latitude: p.lat, longitude: p.lng }} title={p.label} pinColor={p.id === chosen ? COLORS.accent : COLORS.ink} onPress={() => onPick(p)} />)}
    </MapView>
  );
}
const st = StyleSheet.create({ map: { height: 280, width: '100%', borderRadius: RADIUS.sm } });
