/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { type ReactNode } from 'react';
import { Pressable, Text as RNText, View } from 'react-native';
import { useEnv } from '../env';
import { Bar, rowsOf, s, show, Unavailable, type P } from '../shared';
import type { Env } from '../env';
import { Badge } from './Badge';

function Rows({ rows, props, env, secondary }: { rows: Record<string, any>[]; props: any; env: Env; secondary: (row: Record<string, any>) => ReactNode }) {
  return <View>{rows.map((row, i) => {
    const o = props.open;
    const go = o ? () => env.navigate(o.screen, { [o.param]: String(row[o.idField]) }) : undefined;
    return (
      <Pressable key={String(row.id ?? i)} accessibilityRole={go ? 'link' : undefined} onPress={go} disabled={!go} style={{ minHeight: 44, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: COLORS.line }}>
        <RNText style={[s.body, go && { color: COLORS.accent, fontWeight: '600' }]}>{String(row[props.primary ?? props.columns?.[0]?.field] ?? '—')}</RNText>
        {secondary(row)}
      </Pressable>
    );
  })}</View>;
}
export function DataList({ props, unavailable }: P) {
  const env = useEnv();
  const rows = rowsOf(props.rows);
  return <View style={s.card}>{props.title ? <RNText style={s.h3} accessibilityRole="header">{props.title}</RNText> : null}{env.waiting ? <View style={{ gap: 8 }}><Bar /><Bar w="70%" /></View> : unavailable.rows ? <Unavailable reason={unavailable.rows} /> : rows.length === 0 ? <RNText style={s.muted}>{props.empty ?? 'Nothing here.'}</RNText> : <Rows rows={rows} props={props} env={env} secondary={(r) => <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>{props.secondary ? <RNText style={s.muted}>{show(r[props.secondary.field], props.secondary.format, env)}</RNText> : null}{props.badge ? <Badge props={{ text: r[props.badge] }} unavailable={{}} /> : null}</View>} />}</View>;
}
