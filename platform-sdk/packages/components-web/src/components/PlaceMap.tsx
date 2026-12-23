'use client';
import type { LayerGroup, Map as LeafletMap } from 'leaflet';
import { useEffect, useRef, useState } from 'react';

export interface Place { lat: number; lng: number }
export interface Row extends Place { id: string; label: string; detail?: string | null; miles?: number | null }

const pin = (chosen: boolean) =>
  `<svg viewBox="0 0 24 32" width="${chosen ? 36 : 26}" height="${chosen ? 48 : 35}" aria-hidden="true"><path d="M12 1C6 1 1 6 1 12c0 8 11 19 11 19s11-11 11-19C23 6 18 1 12 1Z" fill="var(--color-${chosen ? 'accent' : 'ink'})" stroke="var(--color-surface)" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="var(--color-surface)"/></svg>`;

/**
 * The app that draws this includes Leaflet's own style sheet (leaflet/dist/leaflet.css).
 * A map with a pin for each place. Leaflet draws outside React: React gives it the places and hears back what was
 * picked and where the map was moved to. The pins are for a mouse or a finger. The list beside the map holds the same
 * places for a keyboard or a screen reader, so the pins are kept out of the tab order.
 */
export function PlaceMap({ label, center, places, chosen, tiles, onPick, onMove }: { label: string; center: Place; places: Row[]; chosen: string; tiles: string; onPick: (s: Row) => void; onMove: (p: Place) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | undefined>(undefined);
  const pins = useRef<LayerGroup | undefined>(undefined);
  const [L, setL] = useState<typeof import('leaflet') | undefined>();
  // The newest functions, for listeners that are added once.
  const on = useRef({ onPick, onMove });
  useEffect(() => { on.current = { onPick, onMove }; });

  // Leaflet needs a browser, so it is loaded here and not on the server. It is only loaded by people who reach the map.
  useEffect(() => {
    let left = false;
    void import('leaflet').then((m) => { if (!left) setL(m.default ?? m); });
    return () => { left = true; };
  }, []);

  useEffect(() => {
    if (!L || !box.current) return;
    const m = L.map(box.current, { scrollWheelZoom: false }).setView([center.lat, center.lng], 13);
    L.tileLayer(tiles, { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
    pins.current = L.layerGroup().addTo(m);
    m.on('moveend', () => { const c = m.getCenter().wrap(); on.current.onMove({ lat: c.lat, lng: c.lng }); });
    map.current = m;
    return () => { m.remove(); map.current = undefined; pins.current = undefined; };
    // The place it opens at is read once: later moves are the person's, or come through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [L, tiles]);

  useEffect(() => {
    const m = map.current;
    if (m && m.distance(m.getCenter(), [center.lat, center.lng]) > 5) m.setView([center.lat, center.lng]);
  }, [center]);

  useEffect(() => {
    const layer = pins.current;
    if (!L || !layer) return;
    layer.clearLayers();
    for (const s of places) {
      const picked = s.id === chosen;
      const [w, h] = picked ? [36, 48] : [26, 35];
      // A name comes from a public map anyone can edit. It is set as text (title), never as HTML.
      L.marker([s.lat, s.lng], { icon: L.divIcon({ html: pin(picked), className: '', iconSize: [w, h], iconAnchor: [w / 2, h] }), title: s.label, keyboard: false, zIndexOffset: picked ? 1000 : 0 })
        .on('click', () => on.current.onPick(s))
        .addTo(layer);
    }
  }, [L, places, chosen]);

  // `isolate` keeps Leaflet's own layers, which go up to 1000, below the site's header.
  return <div ref={box} role="application" aria-label={`${label}, on a map. The list after it has the same places.`} className="isolate h-80 w-full rounded-sm border border-muted bg-blush md:h-[28rem]" />;
}
