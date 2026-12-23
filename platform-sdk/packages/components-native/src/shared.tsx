/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS, RADIUS, SPACE } from '@garage/design-tokens/native';
import { formatValue, type State, type Store } from '@garage/renderer';
import type { FinishedElement } from '@garage/screen-schema';
import type { ReactNode } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import type { Env } from './env';

/** What a component receives from the renderer. */
export interface P {
  props: Record<string, any>;
  children?: ReactNode;
  unavailable: Record<string, string>;
  onPress?: () => void;
  onSubmit?: () => void;
  /** Runs one of the screen's actions by name, with what was entered so far. */
  onLater?: (action: string) => Promise<void>;
  /** For a component that looks beyond its own props: its id, all elements, its props as sent, and what is typed. */
  self: { id: string; elements: Record<string, FinishedElement>; raw: Record<string, unknown>; store: Store; state: State };
  field?: { value: unknown; set(v: unknown): void; error?: string | undefined };
}

export const GAP = { sm: SPACE.sm, md: SPACE.md, lg: SPACE.lg } as const;
export const TONE: Record<string, string> = { default: COLORS.ink, muted: COLORS.muted, success: COLORS.success, warning: COLORS.warning, danger: COLORS.danger, info: COLORS.info };
export const TINT: Record<string, string> = { info: COLORS.infoTint, warning: COLORS.warningTint, danger: COLORS.dangerTint, success: COLORS.successTint };
const DISPLAY = { fontFamily: 'serif' } as const;

export const s = StyleSheet.create({
  card: { borderWidth: 1, borderColor: COLORS.line, borderRadius: RADIUS.sm, backgroundColor: COLORS.surface, padding: SPACE.md },
  body: { color: COLORS.ink, fontSize: 16, lineHeight: 24 },
  muted: { color: COLORS.muted, fontSize: 14 },
  h: { ...DISPLAY, color: COLORS.ink, fontSize: 26, lineHeight: 32 },
  h3: { ...DISPLAY, color: COLORS.ink, fontSize: 20, marginBottom: SPACE.sm },
  button: { minHeight: 44, paddingHorizontal: SPACE.lg, justifyContent: 'center', borderRadius: 999, alignSelf: 'flex-start' },
  input: { minHeight: 44, borderWidth: 1, borderColor: COLORS.muted, borderRadius: RADIUS.sm, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: COLORS.surface, color: COLORS.ink, fontSize: 16 },
  label: { color: COLORS.ink, fontWeight: '600', fontSize: 16 },
  err: { color: COLORS.danger, fontWeight: '600', fontSize: 14 },
  bar: { height: 18, borderRadius: 6, backgroundColor: COLORS.line },
});

export const Bar = ({ w = '100%' }: { w?: any }) => <View style={[s.bar, { width: w }]} accessibilityElementsHidden />;
export const Unavailable = ({ reason }: { reason?: string }) => <RNText style={s.muted} accessibilityRole="alert">{reason === 'FORBIDDEN' ? 'You do not have access to this.' : 'Not available right now.'}</RNText>;
export const show = (v: unknown, f: any, env: Env) => (v === null || v === undefined || v === '' ? '—' : formatValue(v, f, env.locale, env.timeZone));
export const rowsOf = (v: unknown): Record<string, any>[] => (Array.isArray(v) ? (v as Record<string, any>[]).filter((r) => r && typeof r === 'object') : []);
