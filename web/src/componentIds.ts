import { coreIds } from '@garage/contracts';
import { DOMAIN_COMPONENT_IDS } from './domains/ids';

/**
 * Every component this app contains, by full id: all of core and the team components in src/domains.
 * Server code uses this (it must not import component code); a test keeps it equal to what the browser registers.
 */
export const componentIds = (): string[] => [...coreIds(), ...DOMAIN_COMPONENT_IDS].sort();
