/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS, SPACE } from '@garage/design-tokens/native';
import { Pressable, Text as RNText, View } from 'react-native';
import { useEnv } from '../env';
import { s, type P } from '../shared';

export function Form({ props, children, onSubmit }: P) {
  const env = useEnv();
  return <View style={{ gap: SPACE.md }}>{children}{onSubmit ? <Pressable accessibilityRole="button" accessibilityState={{ disabled: env.pending }} onPress={() => !env.pending && onSubmit()} style={[s.button, { backgroundColor: COLORS.accent }]}><RNText style={{ color: COLORS.onAccent, fontWeight: '600', fontSize: 16 }}>{props.submitLabel ?? 'Save'}</RNText></Pressable> : null}</View>;
}
