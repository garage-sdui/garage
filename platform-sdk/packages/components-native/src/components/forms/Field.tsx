/* eslint-disable @typescript-eslint/no-explicit-any */
import { type ReactNode } from 'react';
import { Text as RNText, View } from 'react-native';
import { s, type P } from '../../shared';

export const Field = ({ props, field, children }: { props: any; field?: P['field']; children: ReactNode }) => (
  <View style={{ gap: 4 }}><RNText style={s.label}>{props.label}</RNText>{children}{props.help ? <RNText style={s.muted}>{props.help}</RNText> : null}{field?.error ? <RNText style={s.err} accessibilityRole="alert">{field.error}</RNText> : null}</View>
);
export const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));
