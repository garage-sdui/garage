/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { Pressable, Text as RNText } from 'react-native';
import { useEnv } from '../env';
import { s, type P } from '../shared';

export function Button({ props, onPress }: P) {
  const env = useEnv();
  const secondary = props.emphasis === 'secondary';
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: env.pending }} onPress={() => !env.pending && onPress?.()} style={[s.button, secondary ? { borderWidth: 1, borderColor: COLORS.accent, backgroundColor: COLORS.surface } : { backgroundColor: COLORS.accent }]}><RNText style={{ color: secondary ? COLORS.accent : COLORS.onAccent, fontWeight: '600', fontSize: 16 }}>{props.label}</RNText></Pressable>;
}
