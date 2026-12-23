export interface Place { lat: number; lng: number }
export interface Row extends Place { id: string; label: string; detail?: string | null; miles?: number | null }
export interface PlaceMapProps { label: string; center: Place; places: Row[]; chosen: string; tiles: string; onPick: (row: Row) => void; onMove: (place: Place) => void }
