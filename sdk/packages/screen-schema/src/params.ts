import type { z } from 'zod';
import type { ParamDef } from './screen.js';

type Param = z.infer<typeof ParamDef>;
type Declared = Record<string, Param> | undefined;

/**
 * What to type in the studio's Params box for a screen, taken from the screen's own declaration: the params it
 * needs, and the ones that give an example or a list of choices. Paging params and others with nothing to show are
 * left out. Only the screen's team knows which ids exist, so an id without an `example` is shown as `<id>`.
 */
export function paramHint(params: Declared): string {
  const value = (d: Param) => d.example ?? d.default ?? d.choices?.[0] ?? (d.type === 'number' ? '1' : d.type === 'date' ? '2026-12-21' : d.type === 'id' ? '<id>' : '<text>');
  const shown = Object.entries(params ?? {}).filter(([, d]) => d.required || d.example !== undefined || d.choices?.length);
  return shown.map(([name, d]) => `${name}=${value(d)}`).join('&');
}
