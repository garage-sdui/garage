/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS, SPACE } from '@garage/design-tokens/native';
import { Pressable, Text as RNText, View } from 'react-native';
import { useEnv } from '../env';
import { Bar, rowsOf, s, show, Unavailable, type P } from '../shared';

// A table on a phone is a list: the first column is the title, the rest are labelled lines.
export function DataTable({ props, unavailable }: P) {
  const env = useEnv();
  const rows = rowsOf(props.rows);
  const cols: { field: string; label: string; format?: any }[] = props.columns;
  return <View>{props.title ? <RNText style={s.h3} accessibilityRole="header">{props.title}</RNText> : null}{env.waiting ? <View style={[s.card, { gap: 8 }]}><Bar /><Bar /><Bar w="60%" /></View> : unavailable.rows ? <Unavailable reason={unavailable.rows} /> : rows.length === 0 ? <RNText style={s.muted}>{props.empty ?? 'Nothing here.'}</RNText> : (
    <View style={{ gap: SPACE.sm }}>{rows.map((row, i) => {
      const o = props.open;
      const go = o ? () => env.navigate(o.screen, { [o.param]: String(row[o.idField]) }) : undefined;
      return <Pressable key={String(row.id ?? i)} onPress={go} disabled={!go} accessibilityRole={go ? 'link' : undefined} style={[s.card, { minHeight: 44 }]}>
        {cols.map((c, ci) => <RNText key={c.field} style={ci === 0 ? [s.body, { fontWeight: '600' }, go && { color: COLORS.accent }] : s.muted}>{ci === 0 ? '' : `${c.label}: `}{String(show(row[c.field], c.format, env)).replace('_', ' ')}</RNText>)}
      </Pressable>;
    })}</View>)}</View>;
}
