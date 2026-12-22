/* eslint-disable @typescript-eslint/no-explicit-any */
import { Text as RNText, View } from 'react-native';
import { useEnv } from '../env';
import { Bar, s, show, Unavailable, type P } from '../shared';

export function Stat({ props, unavailable }: P) {
  const env = useEnv();
  return <View style={[s.card, { minWidth: 140, flexGrow: 1 }]}><RNText style={s.muted}>{props.label}</RNText>{env.waiting ? <Bar w={90} /> : unavailable.value ? <Unavailable reason={unavailable.value} /> : <RNText style={[s.h3, { marginBottom: 0, marginTop: 4 }]}>{String(show(props.value, props.format, env)).replace('_', ' ')}</RNText>}{props.detail && !env.waiting ? <RNText style={s.muted}>{props.detail}</RNText> : null}</View>;
}
