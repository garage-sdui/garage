'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { formatValue, type Store, type State } from '@garage/renderer';
import type { FinishedElement } from '@garage/screen-schema';
import type { ReactNode } from 'react';
import type { Env } from './env.js';

/** What a component receives from the renderer. */
export interface P {
  props: Record<string, any>;
  children?: ReactNode;
  /** Names of props whose data is missing, with the reason. */
  unavailable: Record<string, string>;
  onPress?: () => void;
  onSubmit?: () => void;
  /** Runs one of the screen's actions by name, with what was entered so far. */
  onLater?: (action: string) => Promise<void>;
  /** For a component that looks beyond its own props: its id, all elements, its props as sent, and what is typed. */
  self: { id: string; elements: Record<string, FinishedElement>; raw: Record<string, unknown>; store: Store; state: State };
  field?: { value: unknown; set(v: unknown): void; error?: string | undefined };
}

export const GAP = { sm: 'gap-sm', md: 'gap-md', lg: 'gap-lg' } as const;
export const TONE: Record<string, string> = { default: 'text-ink', muted: 'text-muted', success: 'text-success font-semibold', warning: 'text-warning font-semibold', danger: 'text-danger font-semibold', info: 'text-info' };
export const BADGE: Record<string, string> = { default: 'bg-blush text-ink', muted: 'bg-blush text-muted', success: 'bg-success-tint text-success', warning: 'bg-warning-tint text-warning', danger: 'bg-danger-tint text-danger', info: 'bg-info-tint text-info' };
export const ALERT: Record<string, string> = { info: 'bg-info-tint border-info text-ink', warning: 'bg-warning-tint border-warning text-ink', danger: 'bg-danger-tint border-danger text-ink', success: 'bg-success-tint border-success text-ink' };
export const statusTone = (s: string) => (['active', 'done', 'scheduled'].includes(s) ? 'success' : ['retired', 'in_service', 'requested'].includes(s) ? 'warning' : 'default');

export const Bar = ({ w = 'w-full' }: { w?: string }) => <span className={`block h-5 ${w} animate-pulse rounded-sm bg-line motion-reduce:animate-none`} aria-hidden="true" />;
export const Unavailable = ({ reason }: { reason?: string }) => (
  <p className="text-sm text-muted" role="status">{reason === 'FORBIDDEN' ? 'You do not have access to this.' : 'Not available right now.'}</p>
);
export const show = (value: unknown, format: any, env: Env) => (value === null || value === undefined || value === '' ? '—' : formatValue(value, format, env.locale, env.timeZone));
export const rowsOf = (v: unknown): Record<string, any>[] => (Array.isArray(v) ? (v as Record<string, any>[]).filter((r) => r && typeof r === 'object') : []);

/** A row of a list or table that opens another screen. */
export function open(env: Env, o: any, row: Record<string, any>) {
  if (!o) return undefined;
  const params = { [o.param]: String(row[o.idField]) };
  return { href: env.hrefFor(o.screen, params), go: () => env.navigate(o.screen, params) };
}
export function RowLink({ target, children }: { target?: ReturnType<typeof open>; children: ReactNode }) {
  if (!target) return <>{children}</>;
  return <a href={target.href} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); target.go(); }} className="font-semibold text-accent underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus">{children}</a>;
}
