/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { Pressable, Text as RNText } from 'react-native';
import { useEnv } from '../env';
import { type P } from '../shared';

export function Link({ props }: P) {
  const env = useEnv();
  const params = Object.fromEntries(Object.entries(props.params ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));
  return <Pressable accessibilityRole="link" onPress={() => env.navigate(props.screen, params)} style={{ minHeight: 44, justifyContent: 'center' }}><RNText style={{ color: COLORS.accent, fontWeight: '600', fontSize: 16, textDecorationLine: 'underline' }}>{props.label}</RNText></Pressable>;
}
