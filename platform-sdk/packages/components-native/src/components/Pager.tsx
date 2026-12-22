/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { Pressable, Text as RNText } from 'react-native';
import { useEnv } from '../env';
import { s, type P } from '../shared';

export function Pager({ props }: P) {
  const env = useEnv();
  if (!props.next) return null;
  return <Pressable accessibilityRole="button" onPress={() => !env.pending && env.setParams({ ...env.params, [props.param ?? 'after']: String(props.next) })} style={[s.button, { borderWidth: 1, borderColor: COLORS.accent }]}><RNText style={{ color: COLORS.accent, fontWeight: '600' }}>Next page</RNText></Pressable>;
}
