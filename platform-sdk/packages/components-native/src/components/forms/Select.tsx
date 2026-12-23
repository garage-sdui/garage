/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { optionsOf, wordsFor } from '@garage/renderer';
import { Pressable, Text as RNText, View } from 'react-native';
import { useEnv } from '../../env';
import { s, type P } from '../../shared';
import { Field, text } from './Field';

export function Select({ props, field }: P) {
  const env = useEnv();
  const options = optionsOf(props);
  if (props.look === 'cards') return <Field props={props} field={field}><View accessibilityRole="radiogroup" style={{ gap: 8 }}>{options.map((o) => {
    const on = field?.value === o.value;
    const detail = props.detail ? wordsFor(o, [props.detail], env.locale, env.timeZone) : undefined;
    return <Pressable key={o.value} accessibilityRole="radio" accessibilityLabel={o.label} accessibilityState={{ checked: on }} onPress={() => field?.set(o.value)} style={[s.card, on && { borderColor: COLORS.accent, borderWidth: 2 }]}><RNText style={[s.body, { fontWeight: '600' }]}>{o.label}</RNText>{detail ? <RNText style={s.muted}>{detail}</RNText> : null}</Pressable>;
  })}</View></Field>;
  return <Field props={props} field={field}><View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{options.map((o) => {
    const on = text(field?.value) === o.value;
    return <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => field?.set(o.value)} style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: on ? COLORS.accent : COLORS.muted, backgroundColor: on ? COLORS.accent : COLORS.surface }}><RNText style={{ color: on ? COLORS.onAccent : COLORS.ink, fontWeight: '600' }}>{o.label}</RNText></Pressable>;
  })}</View></Field>;
}
