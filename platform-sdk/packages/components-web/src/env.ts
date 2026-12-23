'use client';
import { createContext, useContext } from 'react';

/** What every component can ask of the screen around it. */
export interface Env {
  locale: string;
  timeZone: string;
  /** True while a call that will replace data is on its way: data components show skeletons. */
  waiting: boolean;
  /** True from the first moment a call is out: buttons take no presses. */
  pending: boolean;
  navigate(screen: string, params: Record<string, string>): void;
  setParams(params: Record<string, string>): void;
  params: Record<string, string>;
  /** Asks one of the screen's lookups. Undefined when there was no answer. */
  lookup(name: string, input: Record<string, unknown>): Promise<Record<string, unknown> | undefined>;
  /** Keeps what was entered so far with one of the screen's actions, quietly. */
  keep(action: string): Promise<boolean>;
  /** Where map pictures come from, with {z}, {x} and {y}. */
  mapTiles: string;
  hrefFor(screen: string, params: Record<string, string>): string;
}
export const EnvContext = createContext<Env>(null as never);
export const useEnv = () => useContext(EnvContext);
