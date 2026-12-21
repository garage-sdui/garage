import { z } from 'zod';

const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);

/** A place in a screen's state, as a JSON Pointer such as `/order/name`. Plain names only. */
export const StatePath = z
  .string()
  .regex(/^(\/[A-Za-z0-9_-]+)+$/, 'must look like /order/name')
  .refine((path) => !path.split('/').some((part) => FORBIDDEN.has(part)), 'must not name a prototype property');

export const StateRef = z.strictObject({ $state: StatePath });
export const BindRef = z.strictObject({ $bindState: StatePath });

/** Fixed text, or read from state when the screen is drawn. */
export const textOrState = (text: z.ZodType<string>) => z.union([text, StateRef]);

const Scalar = z.union([z.string(), z.number(), z.boolean()]);

/** When an element shows: one state path, truthy, not, equal, not equal, empty, not empty. For looks only. */
export const Visible = z.union([
  z.boolean(),
  z.strictObject({ $state: StatePath, not: z.literal(true).optional() }),
  z.strictObject({ $state: StatePath, eq: Scalar }),
  z.strictObject({ $state: StatePath, neq: Scalar }),
  z.strictObject({ $state: StatePath, empty: z.boolean() }),
]);
export type Visible = z.infer<typeof Visible>;

/** Reads a JSON Pointer such as `/order/lines/0/title` from state. */
export function readState(state: unknown, path: string): unknown {
  let value = state;
  for (const part of path.split('/').slice(1)) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, part)) return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

/** Writes a value at a path, copying what it passes through. Used for form fields. */
export function writeState<T extends Record<string, unknown>>(state: T, path: string, value: unknown): T {
  const parts = path.split('/').slice(1);
  if (parts.some((part) => FORBIDDEN.has(part))) return state;
  const copy = (node: unknown, rest: string[]): unknown => {
    const [head, ...tail] = rest;
    const base = typeof node === 'object' && node !== null && !Array.isArray(node) ? { ...(node as Record<string, unknown>) } : {};
    base[head!] = tail.length === 0 ? value : copy(base[head!], tail);
    return base;
  };
  return copy(state, parts) as T;
}

/** Every `$state` and `$bindState` path an element tree reads. */
export function statePaths(value: unknown): string[] {
  const found = new Set<string>();
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const item = stack.pop();
    if (typeof item !== 'object' || item === null) continue;
    for (const [key, inner] of Object.entries(item)) {
      if ((key === '$state' || key === '$bindState') && typeof inner === 'string') found.add(inner);
      else stack.push(inner);
    }
  }
  return [...found].sort();
}

export const isStateRef = (v: unknown): v is { $state: string } => typeof v === 'object' && v !== null && typeof (v as { $state?: unknown }).$state === 'string';
export const isBindRef = (v: unknown): v is { $bindState: string } => typeof v === 'object' && v !== null && typeof (v as { $bindState?: unknown }).$bindState === 'string';

/** Replaces each { $state } in a value with what state holds. A bound field keeps its path. */
export function resolveValue(value: unknown, state: Record<string, unknown>): unknown {
  if (isStateRef(value)) return readState(state, value.$state);
  if (isBindRef(value)) return readState(state, value.$bindState);
  if (Array.isArray(value)) return value.map((v) => resolveValue(v, state));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveValue(v, state)]));
  return value;
}

/** Whether an element shows, given what the state holds. */
export function isVisible(visible: Visible | undefined, state: Record<string, unknown>): boolean {
  if (visible === undefined || visible === true) return true;
  if (visible === false) return false;
  const value = readState(state, visible.$state);
  if ('eq' in visible) return value === visible.eq;
  if ('neq' in visible) return value !== visible.neq;
  if ('empty' in visible) {
    const empty = value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
    return visible.empty ? empty : !empty;
  }
  return visible.not ? !value : Boolean(value);
}
