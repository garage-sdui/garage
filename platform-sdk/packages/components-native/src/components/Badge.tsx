/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { Text as RNText, View } from 'react-native';
import { TINT, TONE, type P } from '../shared';

export function Badge({ props }: Pick<P, 'props' | 'unavailable'>) {
  const t = String(props.text ?? '');
  const tone = props.tone ?? (['active', 'done', 'scheduled'].includes(t) ? 'success' : ['retired', 'in_service', 'requested'].includes(t) ? 'warning' : 'default');
  return <View style={{ alignSelf: 'flex-start', backgroundColor: TINT[tone] ?? COLORS.blush, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 2 }}><RNText style={{ color: TONE[tone] ?? COLORS.ink, fontWeight: '600', fontSize: 14 }}>{t.replace('_', ' ')}</RNText></View>;
}
