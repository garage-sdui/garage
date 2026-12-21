import { createContext, useContext } from 'react';

export interface Env {
  locale: string;
  timeZone: string;
  waiting: boolean;
  pending: boolean;
  params: Record<string, string>;
  navigate(screen: string, params: Record<string, string>): void;
  setParams(params: Record<string, string>): void;
}
export const EnvContext = createContext<Env>(null as never);
export const useEnv = () => useContext(EnvContext);
