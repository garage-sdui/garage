import { createContext, useContext } from 'react';

export interface Env {
  locale: string;
  timeZone: string;
  waiting: boolean;
  pending: boolean;
  params: Record<string, string>;
  navigate(screen: string, params: Record<string, string>): void;
  setParams(params: Record<string, string>): void;
  /** Asks one of the screen's lookups. Undefined when there was no answer. */
  lookup(name: string, input: Record<string, unknown>): Promise<Record<string, unknown> | undefined>;
  /** Keeps what was entered so far with one of the screen's actions, quietly. */
  keep(action: string): Promise<boolean>;
  /** Where map pictures come from in a browser. A phone draws its own map. */
  mapTiles: string;
}
export const EnvContext = createContext<Env>(null as never);
export const useEnv = () => useContext(EnvContext);
