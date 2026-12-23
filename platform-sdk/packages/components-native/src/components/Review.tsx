/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { reviewRows, stepsOf } from '@garage/renderer';
import { normTypeOf } from '@garage/screen-schema';
import { Pressable, Text as RNText, View } from 'react-native';
import { useEnv } from '../env';
import { s, type P } from '../shared';
import { useSteps } from './Steps';

export function Review({ props, self }: P) {
  const env = useEnv();
  const steps = useSteps();
  const parent = Object.keys(self.elements).find((id) => normTypeOf(self.elements[id]!.type) === 'Steps');
  const rows = reviewRows(self.elements, props.fields, self.state, parent ? stepsOf(self.elements, parent) : [], env.locale, env.timeZone);
  return (
    <View style={[s.card, { padding: 0 }]}>
      {rows.map((r, i) => (
        <View key={r.name} style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderTopWidth: i === 0 ? 0 : 1, borderColor: COLORS.line }}>
          <View style={{ flex: 1 }}><RNText style={s.muted}>{r.label}</RNText><RNText style={[s.body, { fontWeight: '600' }]}>{r.value}</RNText></View>
          {steps && r.step !== undefined ? <Pressable accessibilityRole="button" accessibilityLabel={`Change ${r.label}`} onPress={() => steps.go(r.step!)} style={{ minHeight: 44, justifyContent: 'center' }}><RNText style={{ color: COLORS.accent, textDecorationLine: 'underline' }}>Change</RNText></Pressable> : null}
        </View>
      ))}
    </View>
  );
}
