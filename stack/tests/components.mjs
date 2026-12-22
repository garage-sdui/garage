// Every component the apps contain: what an app built from this code sends with each call.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const contracts = new URL('../../platform-sdk/contracts/', import.meta.url);
export const ALL_COMPONENTS = readdirSync(fileURLToPath(contracts), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((ns) => readdirSync(fileURLToPath(new URL(`${ns.name}/`, contracts))).map((file) => `${ns.name}.${file.replace('.json', '')}`));
