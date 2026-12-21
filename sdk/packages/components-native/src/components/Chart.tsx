/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { Text as RNText, View } from 'react-native';
import { useEnv } from '../env';
import { Bar, rowsOf, s, Unavailable, type P } from '../shared';

export function Chart({ props, unavailable }: P) {
  const env = useEnv();
  const rows = rowsOf(props.rows);
  const max = Math.max(1, ...rows.map((r) => Number(r[props.value]) || 0));
  return <View style={s.card}>{props.title ? <RNText style={s.h3}>{props.title}</RNText> : null}{env.waiting ? <Bar /> : unavailable.rows ? <Unavailable reason={unavailable.rows} /> : rows.map((r, i) => <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 3 }}><RNText style={[s.muted, { width: 80 }]} numberOfLines={1}>{String(r[props.label])}</RNText><View style={{ flex: 1, height: 14, borderRadius: 7, backgroundColor: COLORS.blush }}><View style={{ width: `${((Number(r[props.value]) || 0) / max) * 100}%`, height: 14, borderRadius: 7, backgroundColor: COLORS.accent }} /></View><RNText style={s.muted}>{String(r[props.value])}</RNText></View>)}</View>;
}
