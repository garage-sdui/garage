/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { Pressable, Text as RNText, View } from 'react-native';
import { type P } from '../../shared';
import { Field, text } from './Field';

export function Select({ props, field }: P) {
  const options: { value: string; label: string }[] = Array.isArray(props.options) ? props.options : [];
  return <Field props={props} field={field}><View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{options.map((o) => {
    const on = text(field?.value) === o.value;
    return <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => field?.set(o.value)} style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: on ? COLORS.accent : COLORS.muted, backgroundColor: on ? COLORS.accent : COLORS.surface }}><RNText style={{ color: on ? COLORS.onAccent : COLORS.ink, fontWeight: '600' }}>{o.label}</RNText></Pressable>;
  })}</View></Field>;
}
