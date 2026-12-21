// Made by scripts/domains-index.mjs from the folders in src/domains. Do not edit: run `npm run domains:index`.
import { registerComponent } from '@garage/components-native';
import { VinCard as vehiclesVinCard } from './vehicles/VinCard';

/** Adds every team component to the app. Call once, before a screen is drawn. */
export function registerDomains(): void {
  registerComponent('vehicles.VinCard', vehiclesVinCard as never);
}
