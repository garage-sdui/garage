'use client';
import type { VehiclesVinCardV1Props } from '@garage/contracts/props';

// Owned by the vehicles team (see CODEOWNERS). Its contract is platform-sdk/contracts/vehicles/VinCard.v1.json: the props
// type comes from it, and an app without this component draws the fallback the contract names.
// The website draws it with the same Tailwind tokens as every core component.
export function VinCard({ props }: { props: VehiclesVinCardV1Props }) {
  const vin = String(props.vin ?? '');
  const title = [props.year, props.make, props.model].filter(Boolean).join(' ');
  return (
    <figure className="rounded-sm border border-line bg-surface p-md" aria-label={`Vehicle ${title || vin}`}>
      <figcaption className="text-sm text-muted">{title || 'Vehicle identification number'}</figcaption>
      <p className="mt-1 inline-block rounded-sm border-2 border-ink bg-blush px-md py-1 font-mono text-lg tracking-widest" aria-label={`VIN ${vin.split('').join(' ')}`}>{vin}</p>
    </figure>
  );
}
