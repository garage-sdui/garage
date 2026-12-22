// Everything this page asks the graph for, in one file, so it can be checked against the graph
// (stack/tests/native-pages.test.mjs). One query may ask several teams: the router puts the answer together.

/** The vehicles are the vehicles team's; fuelSummary and fuelDraft are the fuel team's. */
export const START = 'query FuelStart { vehicles(first: 50) { rows { id name status odometer fuelSummary { lastOdometer milesPerGallon } } next } fuelDraft { step vehicleId stationId stationName lat lng filledOn odometer gallons pricePerGallon grade full } }';
export const STATIONS = 'query FuelStations($lat: Float!, $lng: Float!, $miles: Int) { fuelStations(lat: $lat, lng: $lng, miles: $miles) { recorded rows { id name address lat lng miles } } }';
export const SAVE_DRAFT = 'mutation SaveFuelDraft($input: FuelDraftInput!) { saveFuelDraft(input: $input) { step } }';
export const DISCARD_DRAFT = 'mutation DiscardFuelDraft { discardFuelDraft }';
/** The answer goes from the fuel team to the vehicles team for the name, and back to fuel for the new totals. */
export const LOG_FUEL = 'mutation LogFuel($input: FuelLogInput!) { logFuel(input: $input) { problems { field message } log { id total stationName vehicle { name fuelSummary { fills spent milesPerGallon } } } } }';

export interface Vehicle { id: string; name: string; status: string; odometer: number | null; fuelSummary: { lastOdometer: number | null; milesPerGallon: number | null } | null }
export interface Station { id: string; name: string; address: string | null; lat: number; lng: number; miles: number }
export interface Draft { step: number | null; vehicleId: string | null; stationId: string | null; stationName: string | null; lat: number | null; lng: number | null; filledOn: string | null; odometer: string | null; gallons: string | null; pricePerGallon: string | null; grade: string | null; full: boolean | null }
export interface Start { vehicles: { rows: Vehicle[]; next: string | null }; fuelDraft: Draft | null }
export interface Saved { id: string; total: number; stationName: string; vehicle: { name: string; fuelSummary: { fills: number; spent: number; milesPerGallon: number | null } | null } | null }
