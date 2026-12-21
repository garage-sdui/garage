import type { Contract } from './check.js';
import { contracts } from './data.js';

/** Every contract in the package that was built: core and all teams. */
export const loadContracts = (): Contract[] => contracts;

/** The ids of the core components, sorted. What an app that draws all of core says it contains. */
export const coreIds = (): string[] => contracts.filter((c) => c.id.startsWith('core.')).map((c) => c.id).sort();
