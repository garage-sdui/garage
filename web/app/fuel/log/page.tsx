import type { Metadata } from 'next';
import { ask, fetchScreen } from '../../../src/gateway';
import { screenProblem } from '../../../src/ScreenProblem';
import { FuelWizard } from './FuelWizard';
import { START, type Start } from './queries';

// A native page: written by hand, because a map and steps that depend on each other are more than a screen file
// should say. It stands in for the server-driven screen fuel.log at the same address. The phone app still draws
// that screen. Owned by the fuel team (see CODEOWNERS). How this works: stack/docs/create-a-native-page.html
export const metadata: Metadata = { title: 'Fuel · Log' };
export const dynamic = 'force-dynamic';

/** Central Austin, where the made-up businesses are. */
const START_PLACE = { lat: 30.2672, lng: -97.7431 };
/** OpenStreetMap's own tiles are for light use. A real product sets MAP_TILES_URL to a provider it has an agreement with. */
const TILES = process.env.MAP_TILES_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export default async function Page({ searchParams }: { searchParams: Promise<{ vehicleId?: string | string[] }> }) {
  const { vehicleId } = await searchParams;
  const wanted = typeof vehicleId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(vehicleId) ? vehicleId : '';
  try {
    // The screen decides who may open this and whether it is on: permission, app profile, flag, unpublished. So the
    // Studio can turn a native page off with no deploy. The data comes from the graph, like any page's.
    const [, start] = await Promise.all([fetchScreen('fuel.log', wanted ? { vehicleId: wanted } : {}), ask<Start>(START, {})]);
    const vehicles = start.vehicles.rows.filter((v) => v.status !== 'retired');
    return (
      <div className="flex flex-col gap-lg">
        <div><h1 className="font-display text-xl leading-tight sm:text-2xl">Log fuel</h1><p className="mt-1 text-muted">Four short steps. What you enter is kept as you go.</p></div>
        {vehicles.length === 0
          ? <p className="rounded-sm border border-line bg-surface p-lg">You have no vehicle to log fuel for. Ask a manager to give you one.</p>
          : <FuelWizard vehicles={vehicles} draft={start.fuelDraft} vehicleId={wanted} start={START_PLACE} tiles={TILES} />}
      </div>
    );
  } catch (error) {
    return screenProblem(error, `/fuel/log${wanted ? `?vehicleId=${wanted}` : ''}`);
  }
}
